//! The tree: nodes in an arena, single assignment, in dependency order (an
//! operand always comes before the node that reads it), hash-consed, with
//! constant folding that never folds a literal slot
//! (`docs/design/wgsl-input.md`, section 6.2; core-ir.md's finding 3).
//!
//! A front end builds one with [`Tree::input`], [`Tree::literal`],
//! [`Tree::constant`] and [`Tree::op`], and names what it wants with
//! [`Tree::output`]. Every call checks types, units and rates, and a refusal
//! names the op and what it found.

use std::collections::HashMap;
use std::fmt::Write as _;

use crate::ops::{self, Op};
use crate::types::{Base, Rate, Ty, Value};

/// A node's index in its tree.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NodeId(pub u32);

/// A named input. Its rate says where it comes from: `Uniform`, a uniform
/// slot; `Feature`, a column of the feature table; `Vertex` and `Fragment`,
/// a parameter the engine's glue fills.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Input {
    pub name: String,
    pub ty: Ty,
    pub rate: Rate,
}

#[derive(Clone, Debug)]
pub struct Node {
    pub op: Op,
    pub args: Vec<NodeId>,
    pub ty: Ty,
    pub rate: Rate,
}

/// A refusal: what was refused and why, in words a style's author can act on.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TreeError(pub String);

impl std::fmt::Display for TreeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for TreeError {}

/// The most literal slots a tree may hold (CS-55's bound): a uniform block
/// of 1,024 `vec4f` slots, 16 KB.
pub const MAX_LITERALS: usize = 1024;

/// The private style tree.
#[derive(Clone, Debug, Default)]
pub struct Tree {
    nodes: Vec<Node>,
    inputs: Vec<Input>,
    literals: Vec<Value>,
    outputs: Vec<(String, NodeId)>,
    /// Hash-consing: an op, its operands and its type (the type keeps a
    /// missing constant of one type apart from another's).
    interned: HashMap<(Op, Vec<NodeId>, Ty), NodeId>,
}

/// A name the writer can use as is in WGSL: letters, digits and single
/// underscores, starting with a letter (WGSL reserves a leading `__`; this
/// refuses `__` anywhere).
pub(crate) fn plain_name(name: &str) -> bool {
    let mut chars = name.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
        && !name.contains("__")
}

impl Tree {
    pub fn new() -> Tree {
        Tree::default()
    }

    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }
    pub fn node(&self, id: NodeId) -> &Node {
        &self.nodes[id.0 as usize]
    }
    pub fn inputs(&self) -> &[Input] {
        &self.inputs
    }
    /// Each literal slot's value from the source, by slot.
    pub fn literals(&self) -> &[Value] {
        &self.literals
    }
    pub fn outputs(&self) -> &[(String, NodeId)] {
        &self.outputs
    }

    fn push(&mut self, op: Op, args: Vec<NodeId>, ty: Ty, rate: Rate) -> NodeId {
        let key = (op.clone(), args.clone(), ty.clone());
        if let Some(&id) = self.interned.get(&key) {
            return id;
        }
        let id = NodeId(self.nodes.len() as u32);
        self.nodes.push(Node { op, args, ty, rate });
        self.interned.insert(key, id);
        id
    }

    /// An input, read by its name. Asking for one name twice gives the same
    /// node; asking with another type or rate is refused.
    pub fn input(&mut self, name: &str, ty: Ty, rate: Rate) -> Result<NodeId, TreeError> {
        if !plain_name(name) {
            return Err(TreeError(format!(
                "input '{name}': a name is letters, digits and single underscores, starting with a letter"
            )));
        }
        if let Some(i) = self.inputs.iter().position(|x| x.name == name) {
            let have = &self.inputs[i];
            if have.ty != ty || have.rate != rate {
                return Err(TreeError(format!(
                    "input '{name}' is {} at the {} rate, not {ty} at the {rate} rate",
                    have.ty, have.rate
                )));
            }
            return Ok(self.push(Op::Input(i as u32), vec![], ty, rate));
        }
        if ty.base == Base::Str && rate != Rate::Feature {
            return Err(TreeError(format!(
                "input '{name}': a string id comes from the feature table only"
            )));
        }
        if ty.missing && rate != Rate::Feature {
            return Err(TreeError(format!(
                "input '{name}': only a feature table's column may be missing"
            )));
        }
        let index = self.inputs.len() as u32;
        self.inputs.push(Input {
            name: name.to_string(),
            ty: ty.clone(),
            rate,
        });
        Ok(self.push(Op::Input(index), vec![], ty, rate))
    }

    /// A feature table's column (an input at the feature rate).
    pub fn column(&mut self, name: &str, ty: Ty) -> Result<NodeId, TreeError> {
        self.input(name, ty, Rate::Feature)
    }

    /// A uniform input (one value per draw).
    pub fn uniform(&mut self, name: &str, ty: Ty) -> Result<NodeId, TreeError> {
        self.input(name, ty, Rate::Uniform)
    }

    /// A literal slot: a value from the source, at the uniform rate. Every
    /// call makes a new slot, so two equal numbers in the source stay two
    /// slots, and a value edit is a uniform write. It is never folded.
    pub fn literal(&mut self, value: Value, unit: Option<&str>) -> Result<NodeId, TreeError> {
        let base = match value.base() {
            Some(base) => base,
            None => {
                return Err(TreeError(
                    "a literal can't be the missing value; use a constant".into(),
                ));
            }
        };
        if let Value::Float(v) = &value
            && (v.is_empty() || v.len() > 4)
        {
            return Err(TreeError(format!(
                "a literal has 1 to 4 lanes, not {}",
                v.len()
            )));
        }
        if self.literals.len() >= MAX_LITERALS {
            return Err(TreeError(format!(
                "the style has more than {MAX_LITERALS} literal slots (CS-55's bound)"
            )));
        }
        let slot = self.literals.len() as u32;
        self.literals.push(value);
        let ty = Ty {
            base,
            unit: unit.map(str::to_string),
            missing: false,
        };
        Ok(self.push(Op::Literal(slot), vec![], ty, Rate::Uniform))
    }

    /// A constant, written inline and folded. A string is refused: a string
    /// becomes an id per table, so it is always a literal slot.
    pub fn constant(&mut self, value: Value, ty: Ty) -> Result<NodeId, TreeError> {
        match (&value, value.base()) {
            (Value::Missing, _) => {
                if !ty.missing {
                    return Err(TreeError(format!(
                        "the missing value's type must be able to be missing, not {ty}"
                    )));
                }
            }
            (Value::Str(_), _) => {
                return Err(TreeError(
                    "a string is a literal slot (its id depends on the table), never a constant"
                        .into(),
                ));
            }
            (_, Some(base)) if base == ty.base => {}
            (_, _) => return Err(TreeError(format!("the constant {value} isn't a {ty}"))),
        }
        Ok(self.push(Op::Const(value), vec![], ty, Rate::Uniform))
    }

    /// A float constant with no unit.
    pub fn number(&mut self, x: f64) -> NodeId {
        self.constant(Value::float(x), Ty::float())
            .expect("a float constant is always a float")
    }

    /// `op` on `args`. Types, units and missing values follow `ops::type_of`;
    /// the rate is the highest operand's. When every operand is a constant
    /// the result is folded to one; a literal slot is never folded.
    pub fn op(&mut self, op: Op, args: &[NodeId]) -> Result<NodeId, TreeError> {
        if args.iter().any(|a| a.0 as usize >= self.nodes.len()) {
            return Err(TreeError(format!(
                "{}: an operand isn't in this tree",
                op.name()
            )));
        }
        let types: Vec<&Ty> = args.iter().map(|a| &self.node(*a).ty).collect();
        let ty = ops::type_of(&op, &types).map_err(TreeError)?;
        let rate = args
            .iter()
            .map(|a| self.node(*a).rate)
            .max()
            .unwrap_or(Rate::Uniform);
        let consts: Option<Vec<&Value>> = args
            .iter()
            .map(|a| match &self.node(*a).op {
                Op::Const(v) => Some(v),
                _ => None,
            })
            .collect();
        if let Some(values) = consts {
            let folded = ops::apply(&op, &values);
            let ty = if matches!(folded, Value::Missing) {
                ty.maybe_missing()
            } else {
                ty.present()
            };
            return Ok(self.push(Op::Const(folded), vec![], ty, Rate::Uniform));
        }
        let mut args = args.to_vec();
        if op.commutative() {
            args.sort();
        }
        Ok(self.push(op, args, ty, rate))
    }

    /// Names `id` as an output. A name is used once.
    pub fn output(&mut self, name: &str, id: NodeId) -> Result<(), TreeError> {
        if !plain_name(name) {
            return Err(TreeError(format!(
                "output '{name}': a name is letters, digits and single underscores, starting with a letter"
            )));
        }
        if self.outputs.iter().any(|(n, _)| n == name) {
            return Err(TreeError(format!("output '{name}' is named twice")));
        }
        if id.0 as usize >= self.nodes.len() {
            return Err(TreeError(format!(
                "output '{name}' isn't a node of this tree"
            )));
        }
        self.outputs.push((name.to_string(), id));
        Ok(())
    }

    /// The nodes `roots` reach, in dependency order.
    pub fn reached(&self, roots: &[NodeId]) -> Vec<NodeId> {
        let mut keep = vec![false; self.nodes.len()];
        for r in roots {
            keep[r.0 as usize] = true;
        }
        for i in (0..self.nodes.len()).rev() {
            if keep[i] {
                for a in &self.nodes[i].args {
                    keep[a.0 as usize] = true;
                }
            }
        }
        (0..self.nodes.len())
            .filter(|&i| keep[i])
            .map(|i| NodeId(i as u32))
            .collect()
    }

    /// A text listing, for tests and the inspector: one line per node, then
    /// the outputs.
    pub fn listing(&self) -> String {
        let mut out = String::new();
        for (i, n) in self.nodes.iter().enumerate() {
            let what = match &n.op {
                Op::Const(v) => format!("const {v}"),
                Op::Literal(s) => format!("literal #{s} = {}", self.literals[*s as usize]),
                Op::Input(i) => format!("input {}", self.inputs[*i as usize].name),
                op => {
                    let args: Vec<String> = n.args.iter().map(|a| format!("%{}", a.0)).collect();
                    format!("{} {}", op.name(), args.join(" "))
                }
            };
            let _ = writeln!(out, "%{i}: {} {} = {what}", n.ty, n.rate);
        }
        for (name, id) in &self.outputs {
            let _ = writeln!(out, "out {name} = %{}", id.0);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_conses_and_sorts_commutative_operands() {
        let mut t = Tree::new();
        let a = t.column("a", Ty::float()).unwrap();
        let b = t.column("b", Ty::float()).unwrap();
        let x = t.op(Op::Add, &[a, b]).unwrap();
        let y = t.op(Op::Add, &[b, a]).unwrap();
        assert_eq!(x, y);
        let s = t.op(Op::Sub, &[a, b]).unwrap();
        let s2 = t.op(Op::Sub, &[b, a]).unwrap();
        assert_ne!(s, s2);
        assert_eq!(t.column("a", Ty::float()).unwrap(), a);
        assert!(t.column("a", Ty::int()).is_err());
    }

    #[test]
    fn folds_constants_but_never_a_literal_slot() {
        let mut t = Tree::new();
        let two = t.number(2.0);
        let three = t.number(3.0);
        let five = t.op(Op::Add, &[two, three]).unwrap();
        assert!(matches!(&t.node(five).op, Op::Const(v) if *v == Value::float(5.0)));
        let k = t.literal(Value::float(2.0), None).unwrap();
        let k2 = t.literal(Value::float(2.0), None).unwrap();
        assert_ne!(k, k2, "two literals are two slots");
        let sum = t.op(Op::Add, &[k, three]).unwrap();
        assert_eq!(t.node(sum).op, Op::Add);
        assert_eq!(t.literals().len(), 2);
    }

    #[test]
    fn folds_through_pxfm() {
        let mut t = Tree::new();
        let three = t.number(3.0);
        let l = t.op(Op::Log, &[three]).unwrap();
        let e = t.op(Op::Exp, &[l]).unwrap();
        let want = crate::math::exp(crate::math::ln(3.0));
        assert!(
            matches!(&t.node(e).op, Op::Const(Value::Float(v)) if v[0].to_bits() == want.to_bits())
        );
    }

    #[test]
    fn takes_the_highest_rate() {
        let mut t = Tree::new();
        let u = t.uniform("u", Ty::float()).unwrap();
        let c = t.column("c", Ty::float()).unwrap();
        let v = t.input("v", Ty::float(), Rate::Fragment).unwrap();
        let uc = t.op(Op::Mul, &[u, c]).unwrap();
        assert_eq!(t.node(uc).rate, Rate::Feature);
        let ucv = t.op(Op::Add, &[uc, v]).unwrap();
        assert_eq!(t.node(ucv).rate, Rate::Fragment);
    }

    #[test]
    fn refuses_by_name() {
        let mut t = Tree::new();
        assert!(
            t.input("2x", Ty::float(), Rate::Uniform)
                .unwrap_err()
                .0
                .contains("'2x'")
        );
        assert!(t.uniform("s", Ty::string()).is_err());
        assert!(t.uniform("m", Ty::float().maybe_missing()).is_err());
        assert!(t.constant(Value::Str("x".into()), Ty::string()).is_err());
        let n = t.number(1.0);
        t.output("show", n).unwrap();
        assert!(t.output("show", n).unwrap_err().0.contains("twice"));
        let b = t.column("flag", Ty::bool()).unwrap();
        assert!(t.op(Op::Add, &[n, b]).unwrap_err().0.contains("add"));
    }

    #[test]
    fn bounds_the_literal_slots() {
        let mut t = Tree::new();
        for _ in 0..MAX_LITERALS {
            t.literal(Value::float(1.0), None).unwrap();
        }
        assert!(
            t.literal(Value::float(1.0), None)
                .unwrap_err()
                .0
                .contains("1024")
        );
    }

    #[test]
    fn lists_the_tree() {
        let mut t = Tree::new();
        let h = t.column("height", Ty::float().in_unit("m")).unwrap();
        let k = t.literal(Value::float(10.0), Some("m")).unwrap();
        let gt = t.op(Op::Gt, &[h, k]).unwrap();
        t.output("show", gt).unwrap();
        assert_eq!(
            t.listing(),
            "%0: float [m] feature = input height\n\
             %1: float [m] uniform = literal #0 = 10.0\n\
             %2: bool feature = gt %0 %1\n\
             out show = %2\n"
        );
    }
}

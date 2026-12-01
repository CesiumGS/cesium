import "./font.ts";
import "./handbook.css";
import { IconButton } from "@mui/material";
import { Icon, Root } from "@stratakit/mui";
import { unstable_NavigationList as NavigationList } from "@stratakit/structures";
import { svgMoon } from "@stratakit/icons/moon";
import { svgSun } from "@stratakit/icons/sun";
import { StrictMode, useEffect, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { data, day } from "./data.ts";
import { TabBoundary } from "./TabBoundary.tsx";
import { GROUPS, TABS, tabOfPath, type Tab } from "./registry.ts";
import { currentDocsPath, docsHref } from "./nav.ts";

// The exported page: the handbook's tabs on a page of their own, for readers
// outside Dyno (the page's links are `#/<tab>`, nav.ts's default base). In Dyno
// the same tabs are the Docs page (bench/suite/views/Docs.tsx).

// A tab's own pages come after its id: `#/reference/Engine`.
const tabFromHash = (): Tab => tabOfPath(currentDocsPath());

function useTab(): Tab {
  const [tab, setTab] = useState(tabFromHash);
  useEffect(() => {
    const on = () => setTab(tabFromHash());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return tab;
}

type Scheme = "light" | "dark";
const THEME_KEY = "cesium-handbook.theme";

function readTheme(): Scheme | undefined {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : undefined;
  } catch {
    return undefined;
  }
}

function writeTheme(theme: Scheme | undefined): void {
  try {
    if (theme) {
      localStorage.setItem(THEME_KEY, theme);
    } else {
      localStorage.removeItem(THEME_KEY);
    }
  } catch {
    // Not remembered this time; it still changes.
  }
}

/**
 * The system's theme, unless the reader has chosen the other one. A choice
 * lasts until the toggle comes back to the system's theme or the system's
 * theme changes, so it can't leave the page stuck on one theme for good.
 */
function useScheme(): [Scheme, () => void] {
  const query = matchMedia("(prefers-color-scheme: dark)");
  const [stored, setStored] = useState(readTheme);
  const [systemDark, setSystemDark] = useState(query.matches);
  useEffect(() => {
    const on = () => {
      setSystemDark(query.matches);
      writeTheme(undefined);
      setStored(undefined);
    };
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
  }, [query]);
  const system: Scheme = systemDark ? "dark" : "light";
  const scheme = stored ?? system;
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = scheme;
  }, [scheme]);
  return [
    scheme,
    () => {
      const next = scheme === "dark" ? "light" : "dark";
      const choice = next === system ? undefined : next;
      writeTheme(choice);
      setStored(choice);
    },
  ];
}

function App() {
  const tab = useTab();
  const [scheme, toggle] = useScheme();
  // A new tab reads from its top, and a keyboard or screen-reader user lands
  // on its title rather than back in the list.
  const [first, setFirst] = useState(true);
  // A layout effect, so it runs before the tab's own effects: a link to a
  // section scrolls there after this has scrolled to the top, not before.
  useLayoutEffect(() => {
    document.title = `${tab.label}: CesiumJS 2.0 engine handbook`;
    if (first) {
      setFirst(false);
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById("page-title")?.focus({ preventScroll: true });
    document
      .querySelector('.strip a[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest", inline: "center" });
    // Only when the tab changes.
  }, [tab]);
  const View = tab.view;
  const nextScheme = scheme === "dark" ? "light" : "dark";
  return (
    <Root colorScheme={scheme}>
      <div className="shell">
        <div className="side">
          <div className="brand">
            <p className="brand-name">CesiumJS 2.0</p>
            <p className="brand-sub">Engine handbook</p>
          </div>
          <nav aria-label="Handbook tabs">
            {GROUPS.map((group) => (
              <div className="nav-group" key={group.title}>
                <h2>{group.title}</h2>
                <NavigationList.Root
                  items={group.tabs.map((t) => (
                    <NavigationList.Anchor
                      key={t.id}
                      href={docsHref(t.id)}
                      label={t.label}
                      active={t.id === tab.id}
                    />
                  ))}
                />
              </div>
            ))}
          </nav>
          <div className="side-foot">
            <p>
              Data from {data.meta.commit}, {day(data.meta.commitDate)}.
            </p>
            <div>
              <IconButton
                label={`Switch to ${nextScheme} theme`}
                onClick={toggle}
              >
                <Icon href={scheme === "dark" ? svgSun : svgMoon} />
              </IconButton>
            </div>
          </div>
        </div>
        <nav className="strip" aria-label="Handbook tabs, as a strip">
          {TABS.map((t) => (
            <a
              key={t.id}
              href={docsHref(t.id)}
              aria-current={t.id === tab.id ? "page" : undefined}
            >
              {t.label}
            </a>
          ))}
        </nav>
        <main className="main">
          <TabBoundary key={tab.id} label={tab.label}>
            <View />
          </TabBoundary>
          <footer className="stamp">
            <p>
              Built {day(data.meta.generatedAt)} from commit {data.meta.commit}
              {data.meta.dirty ? " plus uncommitted changes" : ""}. This page is
              one self-contained file: it needs no server or network, except to
              follow links to its sources.
            </p>
            <p>
              Set in Inter, copyright The Inter Project Authors, under the{" "}
              <a
                href="https://openfontlicense.org"
                target="_blank"
                rel="noreferrer"
              >
                SIL Open Font License 1.1
              </a>
              .
            </p>
          </footer>
        </main>
      </div>
    </Root>
  );
}

// On paper nothing can be clicked open, so everything prints open.
addEventListener("beforeprint", () => {
  for (const details of document.querySelectorAll("details")) {
    if (!details.open) {
      details.open = true;
      details.dataset.printOpened = "true";
    }
  }
});
addEventListener("afterprint", () => {
  for (const details of document.querySelectorAll<HTMLDetailsElement>(
    "details[data-print-opened]",
  )) {
    details.open = false;
    delete details.dataset.printOpened;
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

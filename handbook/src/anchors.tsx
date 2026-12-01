import { useEffect, type ReactNode } from "react";
import { docsHref, docsSegments } from "./nav.ts";
import "./anchors.css";

/**
 * A long tab's sections can be linked to: `transform-graph/compiler` (under the docs base, nav.ts) opens
 * the tab and scrolls to the section named `compiler`. The part after the
 * tab's id is the tab's own, so a tab that uses it for something else (the
 * transform graph's scenes) keeps its names apart from its sections'.
 */
export function Sec({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="section" id={`sec-${id}`}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/**
 * Scrolls to the section the hash names, now and whenever the hash changes.
 * A tab's figures take a moment to draw, and one above the section moves it
 * down after the first scroll, so the scroll is repeated a few times in the
 * first second and a half, unless the reader has scrolled themselves.
 */
export function useSectionLinks(tab: string, ids: readonly string[]): void {
  useEffect(() => {
    const reader = { moved: false };
    const timers: number[] = [];
    const go = () => {
      const name = docsSegments()[1];
      if (name && ids.includes(name)) {
        document
          .getElementById(`sec-${name}`)
          ?.scrollIntoView({ block: "start" });
      }
    };
    const onHash = () => {
      reader.moved = false;
      go();
    };
    const byReader = () => {
      reader.moved = true;
    };
    go();
    for (const ms of [150, 500, 1200]) {
      timers.push(
        window.setTimeout(() => {
          if (!reader.moved) {
            go();
          }
        }, ms),
      );
    }
    addEventListener("hashchange", onHash);
    for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) {
      addEventListener(type, byReader, { passive: true });
    }
    return () => {
      removeEventListener("hashchange", onHash);
      for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) {
        removeEventListener(type, byReader);
      }
      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
    // The ids are fixed for a tab, so only the tab is a dependency.
  }, [tab]);
}

/** The tab's sections, as links at its top. */
export function OnThisPage({
  tab,
  items,
}: {
  tab: string;
  items: readonly { id: string; title: string }[];
}) {
  return (
    <nav className="on-page" aria-label="On this page">
      <p>On this page</p>
      <ol>
        {items.map((s) => (
          <li key={s.id}>
            <a href={docsHref(`${tab}/${s.id}`)}>{s.title}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

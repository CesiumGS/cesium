import { Component, type ReactNode } from "react";

/** One tab's failure stays in that tab, and the rest of the handbook works. */
export class TabBoundary extends Component<
  { label: string; children: ReactNode },
  { error?: Error }
> {
  override state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }
    return (
      <div className="tab-error" role="alert">
        <h1>{this.props.label} couldn't draw</h1>
        <p>
          The other tabs still work. If this page is being edited, it may just
          be waiting for new data.
        </p>
        <p className="provenance">{error.message}</p>
        <button
          type="button"
          onClick={() => this.setState({ error: undefined })}
        >
          Try again
        </button>
      </div>
    );
  }
}

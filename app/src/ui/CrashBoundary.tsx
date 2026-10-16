import { Component, type ErrorInfo, type ReactNode } from 'react';
import { indexedDbAutosave } from '../io/autosave';
import { downloadBlob } from '../io/files';

interface Props {
  children: ReactNode;
  /** Test seams: where the last autosave is read from, how a file is handed to the user, and how the page reloads. */
  readAutosave?: () => Promise<{ name: string; text: string } | undefined>;
  download?: (text: string, name: string) => void;
  reload?: () => void;
}

interface State {
  error: Error | null;
  /** What the buttons last did, for the user to read. */
  note: string;
}

/**
 * Catches an error thrown while the editor draws, so the page shows what happened instead of a blank screen. The diagram is not
 * lost: it is in the browser's autosave, which this screen can hand over as a file. Nothing is sent anywhere.
 */
export class CrashBoundary extends Component<Props, State> {
  state: State = { error: null, note: '' };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The console is where a developer looks; the page itself never reports anywhere.
    console.error('Graph crashed:', error, info.componentStack);
  }

  private details(): string {
    const e = this.state.error;
    return `${e?.name ?? 'Error'}: ${e?.message ?? ''}\n${(e?.stack ?? '').split('\n').slice(0, 12).join('\n')}`.slice(0, 4000);
  }

  private saveAutosave = async () => {
    try {
      const rec = await (this.props.readAutosave ?? (() => indexedDbAutosave().read()))();
      if (!rec) {
        this.setState({ note: 'There is no autosaved copy in this browser.' });
        return;
      }
      const name = rec.name.replace(/\.(drawio|xml)$/i, '') || 'diagram';
      (this.props.download ?? ((text, file) => downloadBlob(text, file)))(rec.text, `${name}-recovered.drawio`);
      this.setState({ note: `Downloaded ${name}-recovered.drawio.` });
    } catch (e) {
      this.setState({ note: `Could not read the autosaved copy: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  private copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(this.details());
      this.setState({ note: 'Copied the error details.' });
    } catch {
      this.setState({ note: 'The browser did not allow copying. The details are in the box above.' });
    }
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    const btn = 'rounded-field border border-border-strong bg-raised px-3 py-1.5 text-body font-medium text-text hover:bg-panel focus-visible:outline-2';
    return (
      <div role="alert" className="flex min-h-screen items-center justify-center bg-canvas p-4 text-text">
        <div className="flex w-full max-w-lg flex-col gap-3 rounded-card border border-border bg-raised p-5 shadow-float">
          <h1 className="text-title font-semibold">Something went wrong</h1>
          <p className="text-body">
            The editor stopped. Your diagram is not gone: it is autosaved in this browser, and nothing was sent anywhere. Reload to carry on, or download the autosaved copy
            first if you want a file.
          </p>
          <pre className="max-h-40 overflow-auto rounded-field border border-border bg-panel p-2 font-mono text-small" data-testid="crash-details">
            {this.details()}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`${btn} bg-accent text-accent-fg`} onClick={() => (this.props.reload ?? (() => window.location.reload()))()}>
              Reload
            </button>
            <button type="button" className={btn} onClick={() => void this.saveAutosave()}>
              Download autosaved copy
            </button>
            <button type="button" className={btn} onClick={() => void this.copyDetails()}>
              Copy error details
            </button>
          </div>
          <p role="status" className="min-h-5 text-body text-text-muted">
            {this.state.note}
          </p>
        </div>
      </div>
    );
  }
}

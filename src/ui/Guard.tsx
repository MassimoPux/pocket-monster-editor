/** If drawing the editor fails, shows the reason in place of a blank page. */
import { Component } from 'react';
import type { ReactNode } from 'react';

export class Guard extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const version = /OS (\d+[_\d]*)/.exec(navigator.userAgent)?.[1].replace(/_/g, '.');
    return (
      <div className="boot">
        <h2>The editor stopped</h2>
        <p>Your saved work is safe. Reload to try again, and send this to Claude:</p>
        <p>
          <code>
            {error.message} {version && `(iOS ${version})`}
          </code>
        </p>
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}

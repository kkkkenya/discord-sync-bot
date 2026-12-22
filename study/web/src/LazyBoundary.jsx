import { Component } from 'react';

// A part loaded on demand can fail to arrive (offline, or an old build's file after an update). Without this the
// whole app goes blank. React keeps the failed import, so only a reload fetches it again.
export default class LazyBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError?.(); }
  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.quiet) return null;
    return <p className="notice bad" role="alert">This part of Crux didn't load. Check your connection. <button type="button" className="btn plain" onClick={() => window.location.reload()}>Reload</button></p>;
  }
}

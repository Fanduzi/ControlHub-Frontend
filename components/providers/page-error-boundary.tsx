import { Component, type ErrorInfo, type ReactNode } from "react";

import ConsoleError from "@/app/(console)/error";

type Props = {
  resetKey: string;
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export class ConsoleErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is rendered by ConsoleError; avoid noisy duplicate console logs.
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  private reset = () => {
    this.setState({ error: null });
  };

  render() {
    if (this.state.error) {
      return <ConsoleError error={this.state.error} reset={this.reset} />;
    }
    return this.props.children;
  }
}

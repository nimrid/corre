import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Top-level React error boundary that catches unexpected render/lifecycle errors
 * and renders a calm Bone White recovery card instead of a blank screen.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error("[ErrorBoundary] Uncaught render error:", error, errorInfo);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  private handleReturnHome = (): void => {
    window.location.assign("/");
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="min-h-screen flex items-center justify-center bg-brand-bg text-foreground px-4 py-12">
        <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-foreground">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              SOMETHING WENT WRONG
            </p>
            <h1 className="font-serif text-3xl font-normal tracking-tight text-foreground">
              We hit an unexpected error
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Your funds and account remain safe on-chain. You can try rendering this view again or return home.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={this.handleReset}
              className="w-full sm:w-auto rounded-full px-5 inline-flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Try again
            </Button>
            <Button
              type="button"
              onClick={this.handleReturnHome}
              className="w-full sm:w-auto rounded-full px-5"
            >
              Return to home
            </Button>
          </div>
        </div>
      </main>
    );
  }
}

import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { sanitizeText } from '../utils/sanitize';

interface ErrorBoundaryProps {
  children: ReactNode;
  variant?: 'page' | 'section';
  sectionTitle?: string;
  onReset?: () => void;
  resetKeys?: unknown[];
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  resetVersion: number;
}

function formatReadableError(error: unknown): string {
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'An unexpected error occurred.';

  let readable = rawMessage || 'An unexpected error occurred.';
  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: unknown;
      operationType?: unknown;
      path?: unknown;
    };
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      const op = typeof parsed.operationType === 'string' ? parsed.operationType : 'operation';
      const path = typeof parsed.path === 'string' ? parsed.path : 'database';
      readable = `${parsed.error} (${op} on ${path})`;
    }
  } catch {
    // Not structured JSON; use raw message
  }

  return sanitizeText(readable, 240) || 'An unexpected display error occurred.';
}

function haveResetKeysChanged(prevKeys?: unknown[], nextKeys?: unknown[]): boolean {
  if (!prevKeys || !nextKeys) return false;
  if (prevKeys.length !== nextKeys.length) return true;
  for (let i = 0; i < prevKeys.length; i += 1) {
    if (!Object.is(prevKeys[i], nextKeys[i])) return true;
  }
  return false;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '', resetVersion: 0 };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: formatReadableError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `ErrorBoundary (${this.props.sectionTitle || this.props.variant || 'page'}) caught:`,
      error,
      info
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && haveResetKeysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.setState((prev) => ({
        hasError: false,
        message: '',
        resetVersion: prev.resetVersion + 1,
      }));
    }
  }

  private handleReset = (): void => {
    this.setState((prev) => ({
      hasError: false,
      message: '',
      resetVersion: prev.resetVersion + 1,
    }));
    try {
      this.props.onReset?.();
    } catch {
      // Never let a reset callback throw inside the recovery boundary
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return <Fragment key={this.state.resetVersion}>{this.props.children}</Fragment>;
    }

    const variant = this.props.variant || 'page';
    const title = this.props.sectionTitle || 'This section';

    if (variant === 'section') {
      return (
        <div
          role="alert"
          className="w-full bg-white border border-amber-200 rounded-2xl p-6 sm:p-8 text-center shadow-sm"
        >
          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto mb-3">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-slate-900 mb-1">
            {title} ran into an unexpected error
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed mb-4">
            Your saved records are safe. You can reset this section without reloading the entire website.
          </p>
          {this.state.message && (
            <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 max-w-lg mx-auto mb-5 break-words">
              {this.state.message}
            </p>
          )}
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Reload Section / Reset
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="min-h-screen bg-slate-50 flex items-center justify-center p-6"
      >
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-2xl p-8 shadow-sm text-center">
          <div className="w-12 h-12 rounded-xl bg-red-50 border border-red-200 text-red-700 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 mb-2">
            Something went wrong
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed mb-4">
            Your saved data is safe. Try resetting this view or reloading the page.
          </p>
          {this.state.message && (
            <p className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-6 break-words">
              {this.state.message}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }
}

import { AlertTriangle, RotateCcw } from './Icons';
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
          className="error-boundary__box"
        >
          <div className="error-boundary__box--2">
            <AlertTriangle className="error-boundary__icon" aria-hidden="true" />
          </div>
          <h3 className="error-boundary__subheading">
            {title} ran into an unexpected error
          </h3>
          <p className="error-boundary__text">
            Your saved records are safe. You can reset this section without reloading the entire website.
          </p>
          {this.state.message && (
            <p className="error-boundary__text--2">
              {this.state.message}
            </p>
          )}
          <button
            type="button"
            onClick={this.handleReset}
            className="error-boundary__btn"
          >
            <RotateCcw className="error-boundary__icon--2" aria-hidden="true" />
            Reload Section / Reset
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="error-boundary__box--3"
      >
        <div className="error-boundary__box--4">
          <div className="error-boundary__box--5">
            <AlertTriangle className="error-boundary__icon--3" aria-hidden="true" />
          </div>
          <h2 className="error-boundary__heading">
            Something went wrong
          </h2>
          <p className="error-boundary__text--3">
            Your saved data is safe. Try resetting this view or reloading the page.
          </p>
          {this.state.message && (
            <p className="error-boundary__text--4">
              {this.state.message}
            </p>
          )}
          <div className="error-boundary__box--6">
            <button
              type="button"
              onClick={this.handleReset}
              className="error-boundary__btn--2"
            >
              <RotateCcw className="error-boundary__icon--2" aria-hidden="true" />
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="error-boundary__btn--3"
            >
              <RotateCcw className="error-boundary__icon--2" aria-hidden="true" />
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }
}

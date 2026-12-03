import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected UI error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F5F3EE] dark:bg-[#141715] p-6">
          <div className="max-w-md w-full rounded-[4px] border border-[#C93B3B] bg-[#FCFBF7] dark:bg-[#1B201D] p-6 text-center">
            <p className="text-xs font-mono uppercase tracking-wider text-[#991B1B] dark:text-red-400">
              Application Error
            </p>
            <h2 className="mt-2 text-lg font-bold text-[#1A231E] dark:text-[#EAE7DF]">
              Register view interrupted
            </h2>
            <p className="mt-2 text-sm text-[#4D5851] dark:text-stone-400">
              {this.state.errorMessage}
            </p>
            <p className="mt-1 text-xs text-[#6B746E] dark:text-stone-500">
              Your SQLite database and any local attendance drafts remain intact.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center rounded-[3px] bg-[#1B4332] px-4 py-2 text-sm font-semibold text-[#FCFBF7] hover:bg-[#143326] cursor-pointer"
            >
              Reload Register
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

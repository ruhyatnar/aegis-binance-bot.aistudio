import { useState, type FormEvent } from 'react';
import { KeyRound, Lock, LogOut } from 'lucide-react';
import type { AuthStatusResponse } from '../shared/apiTypes';

interface OperatorAuthBarProps {
  authStatus: AuthStatusResponse;
  authenticated: boolean;
  onAuthenticated: (token: string) => void;
  onLogout: () => void;
}

export function OperatorAuthBar({
  authStatus,
  authenticated,
  onAuthenticated,
  onLogout,
}: OperatorAuthBarProps) {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (authenticated) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2636] bg-[#101520] px-4 py-2.5 text-xs lg:px-6">
        <div className="flex items-center gap-2 text-slate-400">
          <Lock className="h-3.5 w-3.5 text-emerald-400" />
          <span>Operator session active</span>
          <span aria-hidden="true">·</span>
          <span>
            {authStatus.mode === 'env_token'
              ? 'Secured via BOT_AUTH_TOKEN'
              : 'Secured via claimed operator passphrase'}
          </span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-[#1A2232] hover:text-white whitespace-nowrap shrink-0"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Lock Session</span>
        </button>
      </div>
    );
  }

  const isSetup = authStatus.requiresSetup;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup && passphrase.trim().length < 8) {
      setError('Operator passphrase must be at least 8 characters.');
      return;
    }
    if (isSetup && passphrase !== confirmPassphrase) {
      setError('Passphrases do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase }),
      });
      const data = (await resp.json()) as { token?: string; error?: string };
      if (!resp.ok || !data.token) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      setPassphrase('');
      setConfirmPassphrase('');
      onAuthenticated(data.token);
    } catch {
      setError('Unable to reach bot server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Operator authentication"
      className="border-b border-[#1E2636] bg-[#121825] px-4 py-4 lg:px-6"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <KeyRound className="h-4 w-4 text-amber-400" />
            <span>
              {isSetup ? 'First-Run Operator Setup' : 'Unlock Operator Controls'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            {isSetup
              ? 'BOT_AUTH_TOKEN is unset. Claim an operator passphrase (stored salted/hashed on the server) to unlock balances, orders, backtesting, and Kill Switch.'
              : 'Enter your operator passphrase or BOT_AUTH_TOKEN to unlock private account data and order execution.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <label htmlFor="operator-passphrase" className="sr-only">
            Operator passphrase
          </label>
          <input
            id="operator-passphrase"
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder={isSetup ? 'Create passphrase (min 8 chars)' : 'Enter operator passphrase'}
            autoComplete={isSetup ? 'new-password' : 'current-password'}
            className="w-56 rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            required
          />
          {isSetup && (
            <>
              <label htmlFor="operator-passphrase-confirm" className="sr-only">
                Confirm passphrase
              </label>
              <input
                id="operator-passphrase-confirm"
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                placeholder="Confirm passphrase"
                autoComplete="new-password"
                className="w-44 rounded-md border border-[#2A3448] bg-[#0B0E14] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                required
              />
            </>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {submitting
              ? 'Verifying...'
              : isSetup
                ? 'Claim Operator Access'
                : 'Unlock Desk'}
          </button>
        </form>
      </div>
      {error && (
        <p role="alert" className="mx-auto mt-2 max-w-6xl text-xs font-medium text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}

import { useState } from 'react';

// Runs an async function and keeps its busy and error state for a button or form.
// `run` returns true when the action worked.
export function useAction(action) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(...args) {
    setBusy(true);
    setError('');
    try {
      await action(...args);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error };
}

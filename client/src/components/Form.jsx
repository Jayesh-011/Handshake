import { useAction } from '../useAction.js';

// A small form. `fields` are input props. onSubmit gets { name: value } and may throw.
export function Form({ fields, button, onSubmit }) {
  const { run, busy, error } = useAction(onSubmit);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await run(Object.fromEntries(new FormData(form)))) form.reset();
  }

  return (
    <form onSubmit={submit}>
      {fields.map(({ label, ...input }) => (
        <label key={input.name}>
          {label}
          <input required {...input} />
        </label>
      ))}
      <button type="submit" className="primary" disabled={busy}>
        {button}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

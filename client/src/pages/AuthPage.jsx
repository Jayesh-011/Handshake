import { useState } from 'react';
import { api } from '../api.js';
import { Form } from '../components/Form.jsx';

const NAME = { name: 'name', label: 'Name', autoComplete: 'name', maxLength: 80 };
const EMAIL = { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' };
const PASSWORD = { name: 'password', label: 'Password', type: 'password' };

export function AuthPage({ onLogin }) {
  const [isNew, setIsNew] = useState(false);
  const fields = isNew
    ? [NAME, EMAIL, { ...PASSWORD, autoComplete: 'new-password', minLength: 8 }]
    : [EMAIL, { ...PASSWORD, autoComplete: 'current-password' }];

  async function submit(values) {
    const { user } = await api('POST', isNew ? '/auth/register' : '/auth/login', values);
    onLogin(user);
  }

  return (
    <main className="auth">
      <h1>Handshake</h1>
      <p className="muted">One contract for every coding agent on your team.</p>
      <Form
        key={String(isNew)}
        fields={fields}
        button={isNew ? 'Create account' : 'Log in'}
        onSubmit={submit}
      />
      <button type="button" className="link" onClick={() => setIsNew(!isNew)}>
        {isNew ? 'I already have an account' : 'Create a new account'}
      </button>
    </main>
  );
}

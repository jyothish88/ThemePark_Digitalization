import { errorMessage, unwrap, useShell } from '@parkpal/shell-sdk';
import { Button, Screen, Text, TextField, useTheme } from '@parkpal/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { authState } from './auth';

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const { api } = useShell();
  const { colors } = useTheme();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    // The button stays enabled (a disabled one is skipped by Tab and hidden from screen readers), so say what's missing.
    const missing = [mode === 'signup' && !name && 'your name', !email && 'your email', !password && 'a password'].filter(Boolean);
    if (missing.length) return setError(`Enter ${missing.join(', ')}.`);
    setBusy(true);
    setError(null);
    try {
      const tokens = await unwrap(
        mode === 'signup'
          ? api.POST('/auth/signup', { body: { email, password, displayName: name } })
          : api.POST('/auth/login', { body: { email, password } }),
      );
      await authState.accept(tokens);
      router.replace('/');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen maxWidth={480}>
      <Text variant="title">{mode === 'signup' ? 'Create your account' : 'Welcome back'}</Text>
      {mode === 'signup' ? <TextField label="Your name" value={name} onChangeText={setName} autoComplete="name" /> : null}
      <TextField label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
      <TextField label="Password" value={password} onChangeText={setPassword} secure autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder={mode === 'signup' ? 'At least 10 characters' : undefined} />
      {error ? <Text color={colors.danger} accessibilityRole="alert">{error}</Text> : null}
      <Button title={mode === 'signup' ? 'Create account' : 'Sign in'} onPress={() => void submit()} loading={busy} />
      <Button title={mode === 'signup' ? 'I already have an account' : 'Create an account instead'} variant="ghost" onPress={() => router.replace(mode === 'signup' ? '/login' : '/signup')} />
    </Screen>
  );
}

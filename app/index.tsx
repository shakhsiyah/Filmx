import { Redirect } from 'expo-router';

export default function Index() {
  // Entry point. Splash drives the first-run flow and then redirects to tabs.
  return <Redirect href="/splash" />;
}

/**
 * Firebase Admin credentials: a service-account key (JSON), or "adc" for the identity of the Google Cloud service the app
 * runs on (Cloud Run in the same project needs no key file).
 */
export async function adminCredential(json: string) {
  const { cert, applicationDefault } = await import('firebase-admin/app');
  return json.trim() === 'adc' ? applicationDefault() : cert(JSON.parse(json));
}

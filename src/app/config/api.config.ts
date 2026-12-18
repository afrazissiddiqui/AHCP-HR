const API_BASE_URL = 'http://alhafiz.vdc.services:8084/ahcp/public';
"Test Connection"

export function isAhcpApiRequest(url: string): boolean {
  return url.includes('alhafiz.vdc.services:8084/ahcp')
    || url.startsWith('/ahcp')
    || url.startsWith('ahcp');
}

/** Pioneer attendance API (proxied in local dev via proxy.conf.json). */
export const BIOMETRICS_API_BASE_URL = resolveBiometricsApiBaseUrl();
export const BIOMETRICS_API_KEY = 'ak_07dd2f9ab665fbad693682fa';

export function isBiometricsApiRequest(url: string): boolean {
  return url.includes('/biometrics-api')
    || url.includes('pioneerattendance.com')
    || url.includes('pioneerbiometrics.com');
}

function resolveBiometricsApiBaseUrl(): string {
  if (typeof window === 'undefined') 
  {
    return 'http://pioneerattendance.com:3002/api';
  }
  // Same-origin path avoids browser CORS. Local dev: proxy.conf.json.
  // Deployed IIS: public/web.config rewrites /biometrics-api → pioneerattendance.com.
  return '/biometrics-api';
}

/** Builds a full API URL: `{API_BASE_URL}/api/{endpoint}` */
export function apiUrl(endpoint: string, baseUrl = API_BASE_URL): string {
  const path = endpoint.replace(/^\/+/, '');
  return `${baseUrl}/api/${path}`;
}
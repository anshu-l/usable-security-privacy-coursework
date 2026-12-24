// The JSON bodies `api` really sends. The server's Pydantic models forbid unknown
// fields, so a stale field name (the app once still sent { phone } after the
// switch to email) is a 422 for every user; tsc alone cannot see it because
// RequestOptions.body is `unknown`.
import { api } from '@/api';

type Sent = { url: string; body: unknown };
let sent: Sent[] = [];

beforeEach(() => {
  sent = [];
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ otp_id: 'A'.repeat(22), resend_after_s: 30, expires_in_s: 600 }), {
      status: 202,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;
});

test('otpRequest sends exactly { email }', async () => {
  await api.otpRequest('kabir.mehta@iiitd.ac.in');
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toMatch(/\/v1\/otp\/request$/);
  expect(sent[0].body).toEqual({ email: 'kabir.mehta@iiitd.ac.in' });
});

test('otpVerify sends exactly { otp_id, code }', async () => {
  await api.otpVerify('A'.repeat(22), '123456').catch(() => undefined);
  expect(sent[0].url).toMatch(/\/v1\/otp\/verify$/);
  expect(sent[0].body).toEqual({ otp_id: 'A'.repeat(22), code: '123456' });
});

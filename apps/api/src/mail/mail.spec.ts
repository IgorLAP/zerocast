import { Logger } from '@nestjs/common';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { testEnv } from '../testing/test-env.js';
import { confirmationEmail } from './confirmation-email.js';
import { FileMailer } from './file.mailer.js';
import { LogMailer } from './log.mailer.js';
import { createMailer } from './mail.module.js';
import { ResendMailer } from './resend.mailer.js';

describe('confirmationEmail', () => {
  it('tem assunto, link e a validade de 24 h', () => {
    const url = 'http://x.co/confirmar?token=a&b=<c>';
    const mail = confirmationEmail(url);
    expect(mail.subject).toBe('Confirme seu e-mail no zerocast');
    expect(mail.text).toContain(url);
    expect(mail.text).toContain('24 horas');
    expect(mail.html).toContain('http://x.co/confirmar?token=a&amp;b=&lt;c&gt;');
    expect(mail.html).toContain('24 horas');
  });
});

describe('ResendMailer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('POST na API do Resend com Bearer, from, to e subject', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await new ResendMailer('re_key', 'zerocast <no-reply@zerocast.dev>').sendConfirmation(
      'foo@example.com',
      'http://x.co/confirmar?token=t',
    );
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer re_key');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      from: 'zerocast <no-reply@zerocast.dev>',
      to: ['foo@example.com'],
      subject: 'Confirme seu e-mail no zerocast',
    });
  });

  it('resposta 500 → rejeita', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x', { status: 500 })));
    await expect(new ResendMailer('k', 'f').sendConfirmation('a@b.co', 'u')).rejects.toThrow('500');
  });

  it('erro com JSON → a mensagem do Resend entra no erro', async () => {
    const body = JSON.stringify({
      statusCode: 403,
      name: 'validation_error',
      message: 'The zerocast.dev domain is not verified.',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 403 })));
    await expect(new ResendMailer('k', 'f').sendConfirmation('a@b.co', 'u')).rejects.toThrow(
      'Resend respondeu 403: validation_error: The zerocast.dev domain is not verified.',
    );
  });

  it('erro sem JSON → corpo em texto, cortado em 300 caracteres', async () => {
    const body = 'x'.repeat(1000);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 502 })));
    const error = await new ResendMailer('k', 'f').sendConfirmation('a@b.co', 'u').catch((e) => e);
    expect((error as Error).message).toBe(`Resend respondeu 502: ${'x'.repeat(300)}`);
  });

  it('envia com sinal de timeout de 4 s', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const spy = vi.spyOn(AbortSignal, 'timeout');
    await new ResendMailer('k', 'f').sendConfirmation('a@b.co', 'u');
    expect(spy).toHaveBeenCalledWith(4000);
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].signal).toBeInstanceOf(
      AbortSignal,
    );
    spy.mockRestore();
  });
});

describe('FileMailer e LogMailer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('FileMailer acrescenta uma linha JSON por e-mail', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'zc-mail-')), 'outbox.jsonl');
    const mailer = new FileMailer(file);
    await mailer.sendConfirmation('a@b.co', 'u1');
    await mailer.sendConfirmation('c@d.co', 'u2');
    const lines = readFileSync(file, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[1]!)).toMatchObject({ to: 'c@d.co', confirmUrl: 'u2' });
  });

  it('LogMailer resolve sem enviar nada', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    await expect(new LogMailer().sendConfirmation('a@b.co', 'u')).resolves.toBeUndefined();
  });
});

describe('createMailer', () => {
  it('escolhe o transporte pelo ambiente', () => {
    expect(createMailer(testEnv({ mailer: 'log' }))).toBeInstanceOf(LogMailer);
    expect(createMailer(testEnv({ mailer: 'file', mailOutboxFile: 'x' }))).toBeInstanceOf(
      FileMailer,
    );
    expect(createMailer(testEnv({ mailer: 'resend', resendApiKey: 'k' }))).toBeInstanceOf(
      ResendMailer,
    );
  });

  it('configuração incompleta lança', () => {
    expect(() => createMailer(testEnv({ mailer: 'file' }))).toThrow('MAIL_OUTBOX_FILE');
    expect(() => createMailer(testEnv({ mailer: 'resend' }))).toThrow('RESEND_API_KEY');
  });
});

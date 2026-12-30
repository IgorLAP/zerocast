import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface VercelConfig {
  buildCommand: string;
  outputDirectory: string;
  rewrites: { source: string; destination: string }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

const config = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'vercel.json'), 'utf8'),
) as VercelConfig;

function header(key: string): string | undefined {
  const all = config.headers.find((entry) => entry.source === '/(.*)')?.headers ?? [];
  return all.find((entry) => entry.key === key)?.value;
}

describe('apps/admin/vercel.json', () => {
  it('builda o admin pelo Nx e serve a SPA estática', () => {
    expect(config.buildCommand).toBe('pnpm nx build admin');
    expect(config.outputDirectory).toMatch(/browser$/);
    expect(config.rewrites).toContainEqual({ source: '/(.*)', destination: '/index.html' });
  });

  it('CSP restrita: scripts só do próprio host, API como única conexão, sem iframe', () => {
    const csp = header('Content-Security-Policy') ?? '';
    const directives = csp.split(';').map((directive) => directive.trim());

    expect(directives).toContain("script-src 'self'");
    expect(directives).toContain('connect-src https://api.zerocast.dev');
    expect(directives).toContain("frame-ancestors 'none'");
  });

  it('Referrer-Policy e X-Content-Type-Options', () => {
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header('X-Content-Type-Options')).toBe('nosniff');
  });
});

describe('build compatível com a CSP', () => {
  it('sem CSS crítico inline: ele injeta um <script> inline que o script-src bloquearia', () => {
    const project = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'project.json'), 'utf8'),
    ) as {
      targets: {
        build: {
          configurations: { production: { optimization: { styles: { inlineCritical: boolean } } } };
        };
      };
    };

    expect(project.targets.build.configurations.production.optimization.styles.inlineCritical).toBe(
      false,
    );
  });
});

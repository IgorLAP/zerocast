import { composePlugins, withNx } from '@nx/next';

/** @type {import('@nx/next/plugins/with-nx').WithNxOptions} */
const nextConfig = {
  nx: {},
  transpilePackages: ['@zerocast/design-system'],
};

export default composePlugins(withNx)(nextConfig);

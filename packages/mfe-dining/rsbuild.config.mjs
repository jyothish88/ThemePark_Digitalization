import { mfeConfig } from '@parkpal/config/rsbuild-mfe';

export default mfeConfig({ name: 'mfe_dining', port: 3103, exposes: { '.': './src/index.ts' } });

import { mfeConfig } from '@parkpal/config/rsbuild-mfe';

export default mfeConfig({ name: 'mfe_pass', port: 3102, exposes: { '.': './src/index.ts' } });

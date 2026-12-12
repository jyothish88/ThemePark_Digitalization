import { mfeConfig } from '@parkpal/config/rsbuild-mfe';

export default mfeConfig({ name: 'mfe_ops', port: 3104, exposes: { '.': './src/index.ts' } });

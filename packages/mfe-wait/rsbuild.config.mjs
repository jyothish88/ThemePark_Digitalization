import { mfeConfig } from '@parkpal/config/rsbuild-mfe';

export default mfeConfig({ name: 'mfe_wait', port: 3101, exposes: { '.': './src/index.ts' } });

import { createAuth } from '@parkpal/shell-sdk';
import { BFF_URL } from './config';
import { refreshStore } from './tokens';

export const { authState, authedFetch } = createAuth(BFF_URL, refreshStore);

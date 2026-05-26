import { config } from './config.js';
import { bindContactAddEvent, BitrixError } from './bitrixClient.js';

try {
  const result = await bindContactAddEvent();
  const handlerUrl = new URL(config.eventHandlerUrl);

  if (config.eventSecret) {
    handlerUrl.searchParams.set('secret', config.eventSecret);
  }

  console.log(JSON.stringify({
    ok: result === true,
    event: 'ONCRMCONTACTADD',
    handler: handlerUrl.toString(),
  }, null, 2));
} catch (error) {
  if (error instanceof BitrixError && error.details?.error === 'WRONG_AUTH_TYPE') {
    console.error([
      'Bitrix24 denied event.bind for the current incoming webhook authorization type.',
      'Use an OAuth/local Bitrix24 app for automatic ONCRMCONTACTADD events.',
      'For incoming webhook mode, run: npm run refresh:auth-links',
    ].join('\n'));
    process.exit(1);
  }

  throw error;
}

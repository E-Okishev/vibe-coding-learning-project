import { config } from './config.js';
import { bindContactAddEvent } from './bitrixClient.js';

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

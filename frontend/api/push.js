// Web Push backend, run by Vercel as a function next to the website.
// The code is in server/push; vercel.json sends /api/push/<action> here.
import { createPushFunction } from '../server/push/index.js';

const handle = createPushFunction(process.env);

export const GET = handle;
export const POST = handle;

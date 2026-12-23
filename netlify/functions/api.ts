import { handleSupabaseApiRequest } from '../../server/supabaseApi.ts';

export default async function handler(req: Request): Promise<Response> {
  return handleSupabaseApiRequest(req);
}

export const config = {
  path: '/api/*',
};

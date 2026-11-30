// Configuration Supabase.
// La clé « anon » est PUBLIQUE par conception : elle est visible par tout
// visiteur du site. La sécurité repose entièrement sur les politiques RLS
// (Row Level Security) et les fonctions RPC définies dans supabase/schema.sql.
// Ne mettez JAMAIS ici la clé « service_role ».
export const SUPABASE_URL = 'https://adjtayveszjaiqhwnndn.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_OATdPCol3krczRK0cJlbrQ_gdQ_F0MP';

// Clé publique VAPID (notifications push). Elle est publique par conception.
// À remplir après génération de la paire de clés ; si vide, l'activation des notifications est masquée.
// Ne mettez JAMAIS ici la clé privée.
export const VAPID_PUBLIC_KEY = 'BMb7aMUea3-04Qu6jz33DKFAiWOagiaNW6BPKMJh-8TR-2dpl2Fa4mZw_8ZutfQA_wNrVTeXb1CnfcJHK_d4H3w';

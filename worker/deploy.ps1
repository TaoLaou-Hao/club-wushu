# Déploiement guidé du Worker de notifications (Windows PowerShell). À lancer DEPUIS le dossier worker/.
# Les secrets ne sont jamais affichés : la clé VAPID privée est générée et envoyée directement à Cloudflare,
# la clé secrète Supabase est saisie masquée. Seule la clé VAPID PUBLIQUE est affichée (à communiquer / mettre dans web/js/config.js).
$ErrorActionPreference = 'Stop'
$name = 'club-wushu-notify-db'

Write-Host '1/6 Connexion Cloudflare (une fenêtre de navigateur s''ouvre : autoriser)'
npx wrangler login

Write-Host '2/6 Création de la base D1 (si une question sur l''ajout de la config apparaît : répondre n)'
$existing = (npx wrangler d1 list --json | ConvertFrom-Json) | Where-Object { $_.name -eq $name }
if (-not $existing) { npx wrangler d1 create $name | Out-Null }
$db = (npx wrangler d1 list --json | ConvertFrom-Json) | Where-Object { $_.name -eq $name }
if (-not $db) { throw 'Base D1 introuvable après création' }
$id = $db.uuid
if (-not $id) { $id = $db.database_id }
(Get-Content wrangler.toml -Raw) -replace 'database_id = ".*?"', ('database_id = "' + $id + '"') | Set-Content wrangler.toml -NoNewline
npx wrangler d1 migrations apply $name --remote

Write-Host '3/6 Génération des clés VAPID (la privée n''est pas affichée)'
$k = node scripts/generate-vapid.mjs --json | ConvertFrom-Json
$k.privateKey | npx wrangler secret put VAPID_PRIVATE_KEY
$k.publicKey  | npx wrangler secret put VAPID_PUBLIC_KEY

Write-Host '4/6 Adresse de contact pour les services push (ex. mailto:contact@votre-club.fr)'
$subject = Read-Host 'VAPID_SUBJECT'
if ($subject -notmatch '^(mailto:|https://)') { throw 'Doit commencer par mailto: ou https://' }
$subject | npx wrangler secret put VAPID_SUBJECT

Write-Host '5/6 Clé secrète Supabase (Settings > API Keys > secret key ; saisie masquée)'
$sec = Read-Host 'SUPABASE_SECRET_KEY' -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
$plain | npx wrangler secret put SUPABASE_SECRET_KEY
$plain = $null

Write-Host '6/6 Déploiement'
npx wrangler deploy

Write-Host ''
Write-Host 'TERMINÉ. Clé VAPID PUBLIQUE à mettre dans web/js/config.js (VAPID_PUBLIC_KEY) :'
Write-Host $k.publicKey

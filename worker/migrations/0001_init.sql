-- Anti-doublon des notifications (D1 club-wushu-notify-db).
-- cle : "pending:<YYYY-MM-DD>" ou "unstaffed:<YYYY-MM-DD>:<HH:MM>:<cours>:<level>"
--       (date, heure de début et intitulé de la séance ; level = jours restants, 2 puis 1)
-- sent_at : horodatage ISO 8601 UTC de l'envoi (purge des clés de plus de 30 jours).
CREATE TABLE IF NOT EXISTS notif_sent (
  cle TEXT PRIMARY KEY,
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_sent_at ON notif_sent (sent_at);

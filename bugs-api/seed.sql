-- Starting list for the known issues board. Everything starts as 'pending', so nothing is public
-- until it's approved on bugs/admin.html. Reddit reporters' usernames weren't known when this was
-- written: fill them in on the admin page before approving.
-- Apply once with:  npx wrangler d1 execute foreverwebapps-bugs --remote --file=seed.sql

INSERT OR IGNORE INTO issues (id, state, title, summary, game, status, fixed_in, device, steps, reporters, source_ref, source_url, created_at, updated_at) VALUES
(1, 'pending',
 'Special Stages show only the background',
 'In the Special Stages the half-pipe, Sonic, Tails and the rings were missing, leaving only the background and HUD. The engine skipped functions the stage declares as "private function". Fixed in 1.0.28, with no file patch needed.',
 's2a', 'fix-testing', '1.0.28', 'Reported on iPhone', '',
 '[{"name":"damiandoky37","source":"github","url":"https://github.com/damiandoky37"},{"name":"obsidianbuzztime-creator","source":"github","url":"https://github.com/obsidianbuzztime-creator"},{"name":"","source":"reddit","url":""}]',
 'github:ForeverWebApps/s2a-web#1', 'https://github.com/ForeverWebApps/s2a-web/issues/1',
 '2026-12-15T00:00:00Z', '2026-12-23T00:00:00Z'),

(2, 'pending',
 'No way to add mods',
 'Mods couldn''t be added. Since 1.0.29 a mod .zip can be added, switched on or off and removed from the Mods screen (Main menu > Mods).',
 'both', 'fixed', '1.0.29', '', '',
 '[{"name":"MalekChaos","source":"github","url":"https://github.com/MalekChaos"},{"name":"damiandoky37","source":"github","url":"https://github.com/damiandoky37"},{"name":"","source":"reddit","url":""}]',
 'github:ForeverWebApps/s1f-web#1', 'https://github.com/ForeverWebApps/s1f-web/issues/1',
 '2026-12-16T00:00:00Z', '2026-12-23T00:00:00Z'),

(4, 'pending',
 'Screen width setting resets after a restart',
 'The screen width picked in the game''s options (Aspect Ratio) went back to the default after restarting. Fixed in 1.0.30; the Mods screen has "Fit to screen" to fill the screen again.',
 'both', 'fixed', '1.0.30', '', '',
 '[{"name":"damiandoky37","source":"github","url":"https://github.com/damiandoky37"}]',
 'github:ForeverWebApps/foreverwebapps.github.io#1', 'https://github.com/ForeverWebApps/foreverwebapps.github.io/issues/1',
 '2026-12-15T00:00:00Z', '2026-12-23T00:00:00Z'),

(5, 'pending',
 'Save files can''t be moved between devices',
 'There was no way to get a save in or out of the app. Since 1.0.29 the Mods screen has Export save and Import save, which also work with the PC and Android versions'' SData.bin.',
 'both', 'fixed', '1.0.29', '', '',
 '[{"name":"","source":"reddit","url":""}]',
 NULL, '',
 '2026-12-22T00:00:00Z', '2026-12-23T00:00:00Z'),

(6, 'pending',
 'Tails has trouble following Sonic in the Special Stages',
 'After the Special Stage fix, Tails sometimes doesn''t follow Sonic properly.',
 's2a', 'open', '', '', '',
 '[{"name":"obsidianbuzztime-creator","source":"github","url":"https://github.com/obsidianbuzztime-creator"}]',
 NULL, 'https://github.com/ForeverWebApps/s2a-web/issues/1',
 '2026-12-23T00:00:00Z', '2026-12-23T00:00:00Z'),

(7, 'pending',
 'Hidden Palace: swinging platform missing',
 'Team Forever''s own release of Sonic 2 Absolute 1.2.2 is missing one of Hidden Palace''s files (Pendulum), so that object may not appear. This comes from the game files, not the port.',
 's2a', 'wontfix', '', '', '',
 '[{"name":"ForeverWebApps","source":"site","url":""}]',
 NULL, '',
 '2026-12-06T00:00:00Z', '2026-12-23T00:00:00Z'),

(8, 'pending',
 'Possible freeze when finishing a Time Attack run',
 'Finishing some Time Attack runs called an engine function in a way the web version can''t handle, which would freeze the game. Fixed in 1.0.31; not yet confirmed in play.',
 's2a', 'fix-testing', '1.0.31', '', '',
 '[{"name":"ForeverWebApps","source":"site","url":""}]',
 NULL, '',
 '2026-12-23T00:00:00Z', '2026-12-23T00:00:00Z');

-- The hub's "mod support." issue duplicates #2: kept as merged (its reporter is already on #2), and
-- recorded so the GitHub sync doesn't add it again
INSERT OR IGNORE INTO issues (id, state, title, summary, game, status, reporters, source_ref, source_url, merged_into, created_at, updated_at) VALUES
(3, 'merged', 'mod support.', 'you can''t add mods', 'both', 'open',
 '[{"name":"damiandoky37","source":"github","url":"https://github.com/damiandoky37"}]',
 'github:ForeverWebApps/foreverwebapps.github.io#2', 'https://github.com/ForeverWebApps/foreverwebapps.github.io/issues/2',
 2, '2026-12-16T00:00:00Z', '2026-12-23T00:00:00Z');

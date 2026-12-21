import { useEffect, useRef, useState } from 'react';
import { Bell, Search, X } from 'lucide-react';
import archive from '../data/franchise-records.json';
import { TeamLogo } from './ui.jsx';

const LEAGUE_TEAMS = archive.teams.map((team) => ({
  id: team.espnId,
  displayName: team.name,
  abbreviation: team.logoCode.toUpperCase(),
  logo: `https://a.espncdn.com/i/teamlogos/nba/500/${team.logoCode}.png`,
}));

export default function GameAlerts({ firstLaunch = false, initialSettings = null, onSave, onClose }) {
  const dialog = useRef(null);
  const [settings, setSettings] = useState(initialSettings);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const android = document.body.dataset.platform === 'android';
  const alerts = window.fullcourt?.gameAlerts;
  const matches = LEAGUE_TEAMS.filter((team) =>
    `${team.displayName} ${team.abbreviation}`.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    if (initialSettings) return undefined;
    let active = true;
    if (alerts) {
      alerts.settings().then((value) => {
        if (active) setSettings(value);
      }).catch(() => {
        if (active) setMessage('Could not load your game alerts.');
      });
    } else {
      setMessage('Game alerts are available in the installed app.');
    }
    return () => { active = false; };
  }, [alerts, initialSettings]);

  const update = (changes) => {
    setSettings((previous) => ({ ...previous, ...changes }));
    setMessage('');
  };

  const toggleTeam = (id) => {
    const teams = settings.teams.includes(id) ? settings.teams.filter((team) => team !== id) : [...settings.teams, id];
    update({ teams });
  };

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const saved = await alerts.save(settings);
      setSettings(saved);
      onSave?.();
      if (saved.teams.length && (saved.tipOff || saved.closeGame) && !saved.allowed) {
        setMessage('Favorites saved. Allow FullCourt notifications in system settings to receive alerts.');
      } else if (firstLaunch) {
        dialog.current.close();
      } else {
        setMessage('Favorites and alerts saved.');
      }
    } catch {
      setMessage('Could not save your game alerts.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog className="game-alerts-dialog" ref={dialog} aria-labelledby="game-alerts-heading" onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}>
      <div className="game-alerts-heading">
        <Bell size={20} aria-hidden="true" />
        <h2 id="game-alerts-heading">{firstLaunch ? 'Pick your favorite teams' : 'Game alerts'}</h2>
        <button type="button" aria-label="Close game alerts" disabled={saving} onClick={() => dialog.current.close()}><X size={20} /></button>
      </div>
      {settings ? (
        <form className="game-alerts-form" onSubmit={save}>
          {firstLaunch ? <p className="game-alerts-note">Choose one or more teams. You can change your picks from the bell any time.</p> : null}
          <fieldset disabled={saving}>
            <legend>Favorite teams <span>{settings.teams.length} selected</span></legend>
            <label className="stats-search game-alerts-search">
              <Search size={16} aria-hidden="true" />
              <input type="search" aria-label="Find a team" placeholder="Find a team" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="game-alerts-teams">
              {matches.map((team) => (
                <label key={team.id}>
                  <input type="checkbox" checked={settings.teams.includes(team.id)} onChange={() => toggleTeam(team.id)} />
                  <TeamLogo team={team} size={20} />
                  <span>{team.displayName}</span>
                </label>
              ))}
              {matches.length ? null : <p>No teams found.</p>}
            </div>
          </fieldset>
          <fieldset className="game-alerts-types" disabled={saving}>
            <legend>Notifications</legend>
            <label><input type="checkbox" checked={settings.tipOff} onChange={(event) => update({ tipOff: event.target.checked })} /> Game starts</label>
            <label><input type="checkbox" checked={settings.closeGame} onChange={(event) => update({ closeGame: event.target.checked })} /> Within 5 points in the final 5 minutes or overtime</label>
          </fieldset>
          <p className="game-alerts-note">{android
            ? 'Open FullCourt before tip-off to start background updates. The home-screen widget follows your favorites even with game alerts turned off.'
            : 'Keep FullCourt running to receive alerts. You can minimize the window.'}</p>
          <div className="game-alerts-actions">
            <p role="status">{message}</p>
            {firstLaunch ? (
              <button type="button" className="game-alerts-skip" disabled={saving}
                onClick={() => dialog.current.close()}>{message.startsWith('Favorites saved.') ? 'Done' : 'Skip for now'}</button>
            ) : null}
            <button type="submit" disabled={saving || (firstLaunch && !settings.teams.length)}>
              {saving ? 'Saving…' : firstLaunch ? 'Save favorites' : 'Save'}
            </button>
          </div>
        </form>
      ) : <p role="status">{message || 'Loading your favorites…'}</p>}
    </dialog>
  );
}

import { useState } from 'react';

type Screen = 'vacancies' | 'skills';
type Profile = 'DE' | 'AT';

export function App() {
  const [screen, setScreen] = useState<Screen>('vacancies');
  const [profile, setProfile] = useState<Profile>('DE');

  return (
    <div className="app-shell">
      <header>
        <p className="brand">Job Agent AI</p>
        <label>
          <span>Preview profile</span>
          <select value={profile} onChange={(event) => {
            if (event.target.value === 'DE' || event.target.value === 'AT') {
              setProfile(event.target.value);
            }
          }}>
            <option value="DE">Germany</option>
            <option value="AT">Austria</option>
          </select>
        </label>
      </header>
      <nav aria-label="Application">
        <button type="button" aria-current={screen === 'vacancies' ? 'page' : undefined}
          onClick={() => setScreen('vacancies')}>Vacancies</button>
        <button type="button" aria-current={screen === 'skills' ? 'page' : undefined}
          onClick={() => setScreen('skills')}>Skills</button>
      </nav>
      <main id="main-content">
        <h1>{screen === 'vacancies' ? 'Vacancies' : 'Skills'}</h1>
        <p>Frontend foundation preview — {profile === 'DE' ? 'Germany' : 'Austria'}.</p>
        <p>This screen will be migrated after the foundation review.</p>
        <p>No account is connected. This preview does not read or save assessments.</p>
      </main>
    </div>
  );
}

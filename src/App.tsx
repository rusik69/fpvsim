import { useEffect } from 'react';
import { useAppStore } from './ui/store';
import { storage } from './data/storage';
import { MenuScreen, FreeFlightScreen, RacesScreen, SchoolScreen } from './ui/Menu';
import { FlightView } from './ui/FlightView';
 import { SettingsModal } from './ui/SettingsModal';
 import { CalibrationModal } from './ui/CalibrationModal';
 import { ProfileEditorModal } from './ui/ProfileEditorModal';

export default function App() {
  const screen = useAppStore((s) => s.screen);
   const settingsOpen = useAppStore((s) => s.settingsOpen);
   const calibrationOpen = useAppStore((s) => s.calibrationOpen);
  const profileEditorOpen = useAppStore((s) => s.profileEditorOpen);

  useEffect(() => {
    const unsubscribe = storage.subscribe((warning) => {
      useAppStore.getState().setStorageWarning(warning);
    });
    return unsubscribe;
  }, []);

  return (
    <div className="app-root">
      {screen === 'menu' ? <MenuScreen /> : null}
      {screen === 'free' ? <FreeFlightScreen /> : null}
      {screen === 'races' ? <RacesScreen /> : null}
      {screen === 'school' ? <SchoolScreen /> : null}
      {screen === 'flight' ? <FlightView /> : null}
       {settingsOpen ? <SettingsModal /> : null}
       {calibrationOpen ? <CalibrationModal /> : null}
      {profileEditorOpen ? <ProfileEditorModal /> : null}
      <div className="desktop-notice" role="note">
        <strong>Desktop simulator</strong>
        <p>ROTORFIELD requires a desktop or laptop with a keyboard and an optional USB radio.</p>
        <p>Open this page on a screen at least 1280×720 wide with a fine pointer.</p>
      </div>
    </div>
  );
}

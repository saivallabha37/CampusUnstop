import React, { useState, useEffect, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { auth } from './firebase';
import { onAuthStateChanged, getRedirectResult } from 'firebase/auth';
import { ThemeProvider } from './contexts/ThemeContext';
import { DialogProvider, useDialog } from './contexts/DialogContext';
import Navigation from './components/Navigation';
import Footer from './components/Footer';
import Home from './pages/Home';
import Events from './pages/Events';
import CreateEvent from './pages/CreateEvent';
import Profile from './pages/Profile';
import Login from './pages/Login';
import Register from './pages/Register';
import { api } from './services/api';
import CompleteProfileModal from './components/CompleteProfileModal';

function AppContent() {
  const { showDialog } = useDialog();
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [needsProfile, setNeedsProfile] = useState(false);
  const [pendingFirebaseUser, setPendingFirebaseUser] = useState(null);
  const isSyncingRef = useRef(false);
  const syncedUidRef = useRef(null);
  const syncedAtRef = useRef(0);
  const manualSignOutRef = useRef(false);
  const redirectStartedRef = useRef(false);
  const redirectResolvedRef = useRef(false);
  const authStateSeenRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Handle redirect result once on application mount (StrictMode-safe)
  useEffect(() => {
    if (redirectStartedRef.current) return;
    redirectStartedRef.current = true;

    getRedirectResult(auth)
      .then(() => {
        // Successful redirect sign-in. onAuthStateChanged will handle profile synchronization.
      })
      .catch(async (error) => {
        if (!mountedRef.current) return;
        console.error('Google Redirect Sign-In error:', error);
        let message = error.message || 'Google Sign-In failed. Please try again.';
        if (error.code === 'auth/account-exists-with-different-credential') {
          message = 'An account already exists with the same email address but different sign-in credentials. Please sign in using the provider associated with this email address.';
        }
        await showDialog({
          type: 'error',
          title: 'Google Sign-In Failed',
          message
        });
      })
      .finally(() => {
        redirectResolvedRef.current = true;
        if (mountedRef.current && authStateSeenRef.current && !isSyncingRef.current) {
          setAuthLoading(false);
        }
      });
  }, [showDialog]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      authStateSeenRef.current = true;

      if (firebaseUser) {
        if (firebaseUser.emailVerified) {
          // If already successfully synced for this Firebase UID, do not re-sync
          if (syncedUidRef.current === firebaseUser.uid) {
            setAuthLoading(false);
            return;
          }

          if (isSyncingRef.current) return;
          isSyncingRef.current = true;
          try {
            // Attempt to sync and fetch CampusUnstop profile
            const profileDataStr = sessionStorage.getItem('pendingProfileData');
            const profileData = profileDataStr ? JSON.parse(profileDataStr) : {};

            const campusUser = await api.syncUser(profileData);
            setUser(campusUser);
            syncedUidRef.current = firebaseUser.uid;
            syncedAtRef.current = Date.now();
            manualSignOutRef.current = false;

            // Clear pending data upon successful sync
            sessionStorage.removeItem('pendingProfileData');
          } catch (error) {
            console.error('Failed to sync user profile:', error);
            syncedUidRef.current = null;
            syncedAtRef.current = 0;
            if (error && error.needsProfile) {
              setPendingFirebaseUser(firebaseUser);
              setNeedsProfile(true);
            } else {
              setUser(null);
              manualSignOutRef.current = true;
              await auth.signOut();
              await showDialog({
                type: 'error',
                title: 'Sign-In Failed',
                message: error?.message || 'Unable to sync your profile. Please check your connection and try again.'
              });
            }
          } finally {
            isSyncingRef.current = false;
            setAuthLoading(false);
          }
        } else {
          // User exists but is unverified
          const droppedShortlyAfterSync =
            syncedUidRef.current &&
            !manualSignOutRef.current &&
            Date.now() - syncedAtRef.current < 15000;
          setUser(null);
          syncedUidRef.current = null;
          syncedAtRef.current = 0;
          if (redirectResolvedRef.current) {
            setAuthLoading(false);
          }
          if (droppedShortlyAfterSync) {
            console.warn('Auth session cleared right after sign-in: emailVerified=false');
            await showDialog({
              type: 'warning',
              title: 'Session Ended',
              message: 'Your Google account email was reported as unverified right after sign-in. Please try signing in again.'
            });
          }
        }
      } else {
        const droppedShortlyAfterSync =
          syncedUidRef.current &&
          !manualSignOutRef.current &&
          Date.now() - syncedAtRef.current < 15000;
        const hadCurrentUser = Boolean(auth.currentUser);
        setUser(null);
        setNeedsProfile(false);
        setPendingFirebaseUser(null);
        syncedUidRef.current = null;
        syncedAtRef.current = 0;
        isSyncingRef.current = false;
        if (redirectResolvedRef.current) {
          setAuthLoading(false);
        }
        if (droppedShortlyAfterSync) {
          console.warn('Auth session cleared unexpectedly right after sign-in', {
            hadCurrentUser
          });
          await showDialog({
            type: 'error',
            title: 'Session Lost After Sign-In',
            message: 'Firebase cleared your session right after signing in (auth state became null). Please try again or check browser storage/cookie settings.'
          });
        }
      }
    });

    return () => unsubscribe();
  }, [showDialog]);

  const handleLogout = async () => {
    try {
      manualSignOutRef.current = true;
      syncedUidRef.current = null;
      syncedAtRef.current = 0;
      await auth.signOut();
      setUser(null);
      setNeedsProfile(false);
      setPendingFirebaseUser(null);
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  const handleProfileComplete = (campusUser) => {
    setUser(campusUser);
    syncedUidRef.current = pendingFirebaseUser?.uid || auth.currentUser?.uid || null;
    syncedAtRef.current = Date.now();
    manualSignOutRef.current = false;
    sessionStorage.removeItem('pendingProfileData');
    setNeedsProfile(false);
    setPendingFirebaseUser(null);
  };

  const handleProfileCancel = async () => {
    try {
      manualSignOutRef.current = true;
      syncedUidRef.current = null;
      syncedAtRef.current = 0;
      await auth.signOut();
    } catch (error) {
      console.error('Sign-out on cancel failed:', error);
    }
    sessionStorage.removeItem('pendingProfileData');
    setNeedsProfile(false);
    setPendingFirebaseUser(null);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#030014] text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-purple-500/20 border-t-purple-500 rounded-full animate-spin"></div>
          <p className="text-gray-400 text-sm">Loading CampusUnstop...</p>
        </div>
      </div>
    );
  }

  return (
    <Router>
      <div className="min-h-screen bg-[#030014] text-white overflow-x-hidden relative transition-colors duration-300 flex flex-col">
        {/* Premium Global Background */}
        <div className="fixed inset-0 z-0 pointer-events-none">
          <div className="absolute inset-0 bg-[linear-gradient(to_right,#4f4f4f2e_1px,transparent_1px),linear-gradient(to_bottom,#4f4f4f2e_1px,transparent_1px)] bg-[size:24px_24px] [mask-image:radial-gradient(ellipse_80%_50%_at_50%_0%,#000_70%,transparent_100%)]"></div>
          <div className="absolute left-1/4 top-0 -z-10 h-[400px] w-[400px] rounded-full bg-purple-600 opacity-20 blur-[120px]"></div>
          <div className="absolute right-1/4 bottom-0 -z-10 h-[400px] w-[400px] rounded-full bg-blue-600 opacity-20 blur-[120px]"></div>
        </div>

        {/* Main Content */}
        <div className="relative z-10 flex flex-col flex-grow">
          <Navigation user={user} onLogout={handleLogout} />
          <main className="pt-16 flex-grow">
            {needsProfile && pendingFirebaseUser && (
              <CompleteProfileModal
                firebaseUser={pendingFirebaseUser}
                onComplete={handleProfileComplete}
                onCancel={handleProfileCancel}
              />
            )}

            <Routes>
              <Route path="/" element={<Home user={user} />} />
              <Route path="/events" element={<Events user={user} />} />
              <Route path="/calendar" element={<Events user={user} />} />
              <Route
                path="/create-event"
                element={user ? <CreateEvent user={user} /> : <Navigate to="/login" />}
              />
              <Route
                path="/profile"
                element={user ? <Profile user={user} onUserUpdated={setUser} /> : <Navigate to="/login" />}
              />
              <Route
                path="/login"
                element={!user ? <Login /> : <Navigate to="/" />}
              />
              <Route
                path="/register"
                element={!user ? <Register /> : <Navigate to="/" />}
              />
            </Routes>
          </main>
          <Footer />
        </div>
      </div>
    </Router>
  );
}

function App() {
  return (
    <ThemeProvider>
      <DialogProvider>
        <AppContent />
      </DialogProvider>
    </ThemeProvider>
  );
}

export default App;
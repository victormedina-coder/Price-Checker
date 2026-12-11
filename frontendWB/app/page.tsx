"use client";

import React, { useState, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import ScreenSaver from "../components/ScreenSaver";
import BranchLoginScreen from "../components/BranchLoginScreen";
import ScanScreen, { ScanScreenHandle } from "../components/ScanScreen";
import ResultScreen from "../components/ResultScreen";
import MaintenanceScreen from "../components/MaintenanceScreen";
import { Location, Product } from "../lib/types";
import { scopeProductToBranch } from "../lib/branchStock";

const IDLE_TIMEOUT = 15; // seconds before screensaver

const subscribeToConnection = (onChange: () => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};
const getIsOffline = () => !navigator.onLine;
const getServerIsOffline = () => false;

export default function Home() {
  const [branch, setBranch] = useState<Location | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [screensaver, setScreensaver] = useState(false);
  const isOffline = useSyncExternalStore(subscribeToConnection, getIsOffline, getServerIsOffline);
  const idleRef = useRef<NodeJS.Timeout | null>(null);
  const scanScreenRef = useRef<ScanScreenHandle>(null);

  const resetIdle = useCallback(() => {
    if (idleRef.current) clearTimeout(idleRef.current);
    if (screensaver) return; // let screensaver handle its own click
    idleRef.current = setTimeout(() => setScreensaver(true), IDLE_TIMEOUT * 1000);
  }, [screensaver]);

  useEffect(() => {
    // Manejo de eventos de inactividad
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    const handleEvent = () => resetIdle();
    
    events.forEach(e => window.addEventListener(e, handleEvent, { passive: true }));
    resetIdle();
    
    return () => {
      events.forEach(e => window.removeEventListener(e, handleEvent));
      if (idleRef.current) clearTimeout(idleRef.current);
    };
  }, [resetIdle]);

  const handleDismissScreensaver = () => {
    setScreensaver(false);
    if (idleRef.current) clearTimeout(idleRef.current);
    idleRef.current = setTimeout(() => setScreensaver(true), IDLE_TIMEOUT * 1000);
    setTimeout(() => scanScreenRef.current?.focusInput(), 80);
  };

  const handleLogin = (location: Location) => {
    setBranch(location);
    setTimeout(() => scanScreenRef.current?.focusInput(), 80);
  };

  const storeName = branch ? `Western Brothers — ${branch.name}` : 'Western Brothers';

  if (process.env.NEXT_PUBLIC_MAINTENANCE === 'true') return <MaintenanceScreen />;

  if (isOffline) {
    return (
      <div style={{
        width: '100%', minHeight: '100vh', 
        display: 'flex', flexDirection: 'column', 
        alignItems: 'center', justifyContent: 'center',
        background: 'var(--surface-alt)',
        padding: 32, textAlign: 'center'
      }}>
        <div style={{
          width: 88, height: 88, borderRadius: '50%',
          background: 'var(--err-bg)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 18px',
          color: 'var(--error)',
          fontSize: 32, fontWeight: 900
        }}>
          !
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 900, color: 'var(--text)', letterSpacing: '-0.04em', marginBottom: 12 }}>
          Sin conexión
        </h1>
        <p style={{ fontSize: 16, color: 'var(--text-muted)', maxWidth: 400, margin: '0 auto', lineHeight: 1.55 }}>
          Problemas de conexión a Internet. Por favor, acércate a un asociado.
        </p>
      </div>
    );
  }

  return (
    <div style={{ width: '100%', minHeight: '100vh', position: 'relative' }}>
      {product ? (
        <ResultScreen
          key={product.name}
          product={product}
          onBack={() => { setProduct(null); setTimeout(() => scanScreenRef.current?.focusInput(), 80); }}
          storeName={storeName}
        />
      ) : (
        <ScanScreen
          ref={scanScreenRef}
          locationId={branch ? branch.id : undefined}
          onResult={result => {
            if (branch) setProduct(scopeProductToBranch(result, branch.id));
          }}
          storeName={storeName}
        />
      )}
      
      {!branch && !screensaver && (
        <BranchLoginScreen onLogin={handleLogin} />
      )}
      
      {screensaver && (
        <ScreenSaver onDismiss={handleDismissScreensaver} />
      )}
    </div>
  );
}

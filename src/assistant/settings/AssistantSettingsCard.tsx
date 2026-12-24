import React, {useCallback, useEffect, useState} from 'react';
import {AppState, View} from 'react-native';
import {Button, Card, Text} from 'react-native-paper';
import {AssistantBridge} from '../native/AssistantBridge';

/** Settings card embedded in PocketPal's existing Android Settings screen. */
export function AssistantSettingsCard() {
  const [overlay, setOverlay] = useState(false);
  const [accessibility, setAccessibility] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [canOverlay, isConnected] = await Promise.all([
        AssistantBridge.canDrawOverlays(),
        AssistantBridge.isAccessibilityEnabled(),
      ]);
      setOverlay(canOverlay);
      setAccessibility(isConnected);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const enableOverlay = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!overlay) {
        await AssistantBridge.openOverlayPermissionSettings();
      } else {
        await AssistantBridge.startFloatingButton();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await refresh();
    }
  };

  const stopOverlay = async () => {
    setBusy(true);
    try {
      await AssistantBridge.stopFloatingButton();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const enableAccessibility = async () => {
    try {
      await AssistantBridge.openAccessibilitySettings();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Card elevation={0} style={{marginBottom: 12}}>
      <Card.Title title="Jarvis local" subtitle="Voz e controle do Android" />
      <Card.Content>
        <View style={{gap: 8}}>
          <Text>
            Sobreposição: {overlay ? 'permissão concedida' : 'precisa de permissão'}
          </Text>
          <Button mode="outlined" loading={busy} disabled={busy} onPress={enableOverlay}>
            {overlay ? 'Iniciar botão flutuante' : 'Permitir botão flutuante'}
          </Button>
          <Button mode="text" disabled={busy} onPress={stopOverlay}>
            Desativar botão flutuante
          </Button>
          <Text>
            Acessibilidade: {accessibility ? 'serviço conectado' : 'não conectado'}
          </Text>
          <Button mode="outlined" onPress={enableAccessibility}>
            Abrir configurações de acessibilidade
          </Button>
          <Button mode="text" onPress={() => void refresh()}>
            Atualizar permissões
          </Button>
          {error ? <Text>{error}</Text> : null}
        </View>
      </Card.Content>
    </Card>
  );
}

import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { EnhanceSettings } from '../types';

/**
 * Root navigation routes for Clean Scan.
 *
 * Flow: Splash -> (Onboarding, first run only) -> Home -> Scan
 * -> Crop -> Enhance -> Result. History and Settings are reachable
 * from Home. Route params are the contract between the UI agent's
 * screens and the enhancement engine — do not rename them casually.
 */
export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Home: undefined;
  Scan: undefined;
  Crop: {
    uri: string;
    width: number;
    height: number;
  };
  Enhance: {
    uri: string;
    width: number;
    height: number;
    isDocument?: boolean;
    /** Original uncropped photo URI for true Before/After comparison. */
    sourceUri?: string;
  };
  Result: {
    /** Cleaned output image URI. */
    uri: string;
    /** Source image URI (before cleaning). */
    originalUri: string;
    width: number;
    height: number;
    bytes: number;
    settings: EnhanceSettings;
  };
  History: undefined;
  Settings: undefined;
};

export type SplashScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Splash'
>;
export type OnboardingScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Onboarding'
>;
export type HomeScreenProps = NativeStackScreenProps<RootStackParamList, 'Home'>;
export type ScanScreenProps = NativeStackScreenProps<RootStackParamList, 'Scan'>;
export type CropScreenProps = NativeStackScreenProps<RootStackParamList, 'Crop'>;
export type EnhanceScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Enhance'
>;
export type ResultScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Result'
>;
export type HistoryScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'History'
>;
export type SettingsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Settings'
>;

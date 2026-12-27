import type {ProviderRef} from '../native/types';

export type BrowseSource =
  | {kind: 'local'; rootPath: string}
  | {kind: 'smb'; connectionId: string; rootPath: string};

export type RootStackParamList = {
  Main: undefined;
  Browser: {
    source: BrowseSource;
    initialPath: string;
    title: string;
    sourceLabel: string;
  };
  SmbForm: {connectionId?: string} | undefined;
  Player: {
    providerRef: ProviderRef;
    title: string;
    sourceLabel: string;
    uri: string;
    rootPath: string;
  };
  ComicReader: {
    providerRef: ProviderRef;
    fileName: string;
    sourceLabel: string;
    uri: string;
  };
};

export type MainTabParamList = {
  Home: undefined;
  Sources: undefined;
  Settings: undefined;
};

import { roleText } from "@/lib/role-messages";
import { InteractiveActivity } from "@/components/interactive-activity";
import { attentionMessages } from "@/lib/attention-messages";
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Link, Stack, ThemeProvider, enableLegacyHeaderAppearance } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Pressable, useColorScheme, View } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DemoFrame } from '@/components/demo-bar';
import { PairingLinkHandler } from '@/components/pairing-link-handler';
import { FontsLoadedContext, Text, useFont } from '@/components/text';
import { AuthProvider, useAuth } from '@/lib/auth-context';
import { DemoProvider, useDemo } from '@/lib/demo-context';
import { FONT_FILES } from '@/lib/font-assets';
import { touch, useTheme } from '@/lib/theme';

// These screens are built for a solid navigation bar with the screen below it. On iOS 26 and later the
// bar is translucent and lies over the screen unless this is called (seen on the simulator: the bar
// covered the demo label and the first line of every screen). expo-router marks the call deprecated:
// when it is removed, each screen has to inset its own content by the header height instead.
enableLegacyHeaderAppearance();

// A header link is a full-size touch target around its words, with room on the side facing the title.
function HeaderLink({ href, label, side }: { href: '/settings' | '/rooms'; label: string; side: 'left' | 'right' }) {
  const theme = useTheme();
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" hitSlop={8} style={{ minHeight: touch.min, minWidth: touch.min, justifyContent: 'center', alignItems: side === 'left' ? 'flex-start' : 'flex-end', ...(side === 'left' ? { marginRight: 16 } : {}) }}>
        {/* Header text grows with the person's text size, but only so far: the title beside it needs room. */}
        <Text maxFontSizeMultiplier={1.3} style={{ color: theme.accentText, fontWeight: '500', fontSize: 16 }}>
          {label}
        </Text>
      </Pressable>
    </Link>
  );
}

const SettingsLink = () => <HeaderLink href="/settings" label="Settings" side="right" />;
const RoomsLink = () => <HeaderLink href="/rooms" label="Rooms" side="left" />;

// Every screen sits inside the top safe area. On iOS 26 and later the navigation bar lies over the
// screen and reports its height through the safe area (react-native-screens 4.30); without this the
// top of each screen, and the demo label, slide under the bar and the clock. Where the bar is laid
// out above the screen the inset is zero and this adds nothing.
// While the demo is on, every screen also carries its label; in the real app that adds nothing.
function ScreenFrame({ children }: { children: React.ReactElement }) {
  const theme = useTheme();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: theme.background }}>
      <DemoFrame>{children}</DemoFrame>
    </SafeAreaView>
  );
}
const screenLayout = ({ children }: { children: React.ReactElement }) => <ScreenFrame>{children}</ScreenFrame>;

function RootStack({ ready }: { ready: boolean }) {
  const { state } = useAuth();
  const demo = useDemo();
  const theme = useTheme();
  const headerTitleStyle = useFont({ fontWeight: '600' });
  if (state.status === 'loading' || !ready || !demo.ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.background }}>
        <ActivityIndicator />
      </View>
    );
  }
  // The same screens serve a paired phone and the demo; what they talk to differs (lib/use-api.ts).
  const inside = state.status === 'paired' || demo.on;
  return (
    <Stack screenOptions={{ headerTitleStyle }} screenLayout={screenLayout}>
      <Stack.Protected guard={inside}>
        <Stack.Screen name="index" options={{ title: 'Conversations', headerLeft: RoomsLink, headerRight: SettingsLink }} />
        <Stack.Screen name="search" options={{ title: 'Search' }} />
        <Stack.Screen name="rooms/index" options={{ title: 'Rooms' }} />
        <Stack.Screen name="rooms/[id]" options={{ title: 'Room' }} />
        <Stack.Screen name="thread/[id]" options={{ title: 'Conversation' }} />
        <Stack.Screen name="files/[id]/index" options={{ title: 'Files' }} />
        <Stack.Screen name="files/[id]/view" options={{ title: 'File' }} />
        <Stack.Screen name="new" options={{ title: 'New conversation', presentation: 'modal' }} />
        <Stack.Screen name="roles" options={{ title: roleText("roles.overview") }} />
        <Stack.Screen name="notifications" options={{ title: attentionMessages["away.notifications"] }} />
        <Stack.Screen name="settings" options={{ title: 'Settings' }} />
        <Stack.Screen name="agents/index" options={{ title: 'Agents' }} />
        <Stack.Screen name="agents/[id]" options={{ title: 'Agent' }} />
        <Stack.Screen name="room-settings" options={{ title: 'Room' }} />
        <Stack.Screen name="room-details" options={{ title: 'Room details' }} />
      </Stack.Protected>
      <Stack.Protected guard={!inside}>
        <Stack.Screen name="pair" options={{ title: 'Chief of Noumenon' }} />
        <Stack.Screen name="scan" options={{ title: 'Scan QR code', presentation: 'modal' }} />
      </Stack.Protected>
    </Stack>
  );
}

// Headers, screen backgrounds and borders come from the same palette as the screens themselves.
function useNavigationTheme() {
  const theme = useTheme();
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme;
  return { ...base, colors: { ...base.colors, background: theme.background, card: theme.background, text: theme.text, border: theme.border, primary: theme.accentText } };
}

export default function RootLayout() {
  const navigationTheme = useNavigationTheme();
  // The screens wait for the fonts; if they cannot load, the app carries on in the system font.
  const [loaded, failed] = useFonts(FONT_FILES);
  return (
    <KeyboardProvider>
      <ThemeProvider value={navigationTheme}>
        <FontsLoadedContext.Provider value={loaded}>
          <AuthProvider>
            <DemoProvider>
              <StatusBar style="auto" />
              <PairingLinkHandler />
              <InteractiveActivity><RootStack ready={loaded || failed !== null} /></InteractiveActivity>
            </DemoProvider>
          </AuthProvider>
        </FontsLoadedContext.Provider>
      </ThemeProvider>
    </KeyboardProvider>
  );
}

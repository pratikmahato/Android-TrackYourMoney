import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card, Chip, ChipRow } from '@/components/ui';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { usePrefs } from '@/i18n/prefs';
import { addDays, fromISODate, toISODate } from '@/lib/dates';
import { haptic } from '@/lib/haptics';

/**
 * Today / yesterday / two days ago as one-tap chips, plus "Pick date" for anything
 * older. The chosen day is spelled out below in the user's calendar (BS or AD).
 */
export function DateField({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const theme = useTheme();
  const scheme = useColorScheme();
  const { t, date } = usePrefs();
  const [picking, setPicking] = useState(false);
  const today = toISODate(new Date());
  const quick = [
    { iso: today, label: t('add.today') },
    { iso: addDays(today, -1), label: t('add.yesterday') },
    { iso: addDays(today, -2), label: t('add.dayBefore') },
  ];
  const isQuick = quick.some((o) => o.iso === value);

  function choose(iso: string) {
    haptic.select();
    setPicking(false);
    onChange(iso);
  }

  return (
    <>
      <ChipRow>
        {quick.map((o) => (
          <Chip key={o.iso} label={o.label} icon="calendar" selected={value === o.iso} onPress={() => choose(o.iso)} />
        ))}
        <Chip
          label={t('add.pickDate')}
          icon="calendar"
          selected={!isQuick || picking}
          onPress={() => {
            haptic.select();
            setPicking((p) => !p);
          }}
        />
      </ChipRow>
      {picking && Platform.OS === 'ios' && (
        <Card>
          <DateTimePicker
            mode="date"
            display="inline"
            value={fromISODate(value)}
            maximumDate={new Date()}
            onValueChange={(_event, picked) => choose(toISODate(picked))}
            themeVariant={scheme === 'dark' ? 'dark' : 'light'}
            accentColor={theme.brand}
          />
        </Card>
      )}
      {picking && Platform.OS !== 'ios' && (
        // Android shows the picker as a dialog.
        <DateTimePicker
          mode="date"
          value={fromISODate(value)}
          maximumDate={new Date()}
          onValueChange={(_event, picked) => choose(toISODate(picked))}
          onDismiss={() => setPicking(false)}
        />
      )}
      <ThemedText themeColor="textSecondary">{date(value)}</ThemedText>
    </>
  );
}

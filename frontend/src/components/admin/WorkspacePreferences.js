import { useState } from 'react';
import { toast } from 'sonner';
import { useFeatures } from '../../context/FeaturesContext';
import { getWorkspacePreferences, workspacePreferenceFields } from '../../lib/workspacePreferences';
import { loadWorkspaceSettings, rawWorkspaceSettings, saveWorkspaceSettings } from '../../lib/workspaceSettings';
import {useSettingReview} from './SettingsReview';
import { Button } from '../ui/button';

export function WorkspacePreferences({ area }) {
  return <PreferenceForm key={area} area={area} />;
}

function PreferenceForm({ area }) {
  const { isEnabled } = useFeatures();
  const review = useSettingReview();
  const fields = workspacePreferenceFields(area, isEnabled);
  const [expected, setExpected] = useState(() => rawWorkspaceSettings(area));
  const [values, setValues] = useState(() => getWorkspacePreferences(area, isEnabled));

  async function save(event) {
    event.preventDefault();
    const next = Object.fromEntries(fields.map(field => [
      field.key, field.choices.some(([key]) => key === values[field.key]) ? values[field.key] : field.initial,
    ]));
    try {
      const current = () => getWorkspacePreferences(area, isEnabled);
      const apply = () => saveWorkspaceSettings(area, next, expected);
      if (review) {
        const labels = Object.fromEntries(fields.map(f => [f.key,f.label]));
        const display = values => Object.fromEntries(fields.map(f => [f.key, f.choices.find(([key])=>key===values[f.key])?.[1] || values[f.key]]));
        await review({before:display(current()),after:display(next),labels,refresh:async()=>{await loadWorkspaceSettings();return {before:display(current())};}},apply);
      } else await apply();
      setExpected(next);
      setValues(next);
      toast.success('Настройки панели сохранены');
    } catch (error) {
      if (error.cancelled) return;
      toast.error(error.response?.data?.detail || 'Не удалось сохранить настройки панели');
    }
  }

  return <form onSubmit={save} className="space-y-4" data-testid={'workspace-preferences-' + area}>
    {fields.map(field => <label key={field.key} className="block space-y-1 text-sm font-medium">
      <span>{field.label}</span>
      <select className="block h-10 w-full max-w-sm rounded-md border px-3" value={values[field.key]} onChange={e => setValues({ ...values, [field.key]: e.target.value })} data-testid={'preference-' + field.key}>
        {field.choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>)}
    <Button type="submit" className="bg-teal-600 text-white hover:bg-teal-700">Сохранить настройки</Button>
  </form>;
}

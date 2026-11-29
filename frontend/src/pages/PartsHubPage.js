import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useFeatures } from '../context/FeaturesContext';
import AiAssistantPage from './AiAssistantPage';
import PartsFinderPage from './PartsFinderPage';

export default function PartsHubPage() {
  const { user } = useAuth();
  const { isOn, loaded } = useFeatures();
  if (!loaded) return null;
  if (user && user.role !== 'manager' && isOn('parts_finder')) return <PartsFinderPage />;
  if (isOn('ai_assistant')) return <AiAssistantPage />;
  return isOn('parts_finder') && !user ? <PartsFinderPage /> : <Navigate to="/" replace />;
}

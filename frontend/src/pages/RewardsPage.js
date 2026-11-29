import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { PauseCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import BonusPage from './BonusPage';
import { RewardChooser, showCashbackAccessError } from '../components/rewards/RewardChooser';
import { OzonRewardView } from '../components/rewards/OzonRewardView';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export default function RewardsPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);

  const [loadError, setLoadError] = useState(false);
  const load = useCallback(async () => {
    setLoadError(false);
    try { const {data} = await axios.get(API + '/rewards/me'); setInfo(data); }
    catch { setLoadError(true); }
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user) { navigate('/login'); return; }
    load();
  }, [user, loading, navigate, load]);

  if (loadError) return <section className="max-w-lg mx-auto p-8" role="status">Не удалось загрузить программы. <button className="text-teal-700 underline" onClick={load}>Повторить</button></section>;
  if (!info) {
    return (
      <div className="min-h-screen flex items-center justify-center" data-testid="rewards-loading">
        <div className="w-8 h-8 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const cashInfo = <button className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium" data-testid="public-cashback-info" onClick={async () => {
    try {
      await axios.get(API + '/rewards/cashback-access');
      toast.info(info.chosen === 'cashback' ? 'Кэшбэк подключён' : 'Для смены бонусной системы обратитесь к менеджеру.');
    } catch (error) { showCashbackAccessError(error, navigate); }
  }}>Кэшбэк</button>;
  if (info.system === 'points') return <><div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8"><p className="pt-6 text-lg font-semibold" data-testid="rewards-points-balance">Доступно баллов: {new Intl.NumberFormat('ru-RU').format(info.points || 0)}</p>{cashInfo}</div><BonusPage /></>;

  return (
    <div className="min-h-screen" data-testid="rewards-page">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {info.system === 'ozon' && <><OzonRewardView info={info} />{cashInfo}</>}
        {info.system === 'cashback' && <section data-testid="public-cashback-active">
          <h1 className="text-3xl font-bold text-slate-900">Кэшбэк</h1>
          <p className="mt-2 text-slate-600">Программа подключена.</p>
        </section>}
        {!info.system && !info.chosen && <RewardChooser options={info.options} onChosen={load} />}
        {!info.system && info.chosen && (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 max-w-xl" data-testid="reward-system-disabled">
            <PauseCircle className="w-10 h-10 text-slate-400 mb-4" />
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Бонусная система временно отключена</h1>
            <p className="mt-2 text-slate-500">Начисления по вашей бонусной системе приостановлены. Обратитесь к менеджеру, если хотите перейти на другую систему.</p>
          </div>
        )}
      </div>
    </div>
  );
}

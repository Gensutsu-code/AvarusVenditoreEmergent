import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/button';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [pendingRole, setPendingRole] = useState(null);

  const [identity,setIdentity]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  async function submit(e) {
    e.preventDefault(); setPendingRole('account'); setError('');
    try {
      const account=await login(identity.trim(),password);
      navigate(({partner:'/partner',admin:'/admin',manager:'/manager'})[account.user.role] || '/catalog',{replace:true});
    } catch(err) {
      setError(err.response?.data?.detail || 'Не удалось войти. Попробуйте ещё раз.');
    } finally {setPendingRole(null);}
  }

  return (
    <section className="grid min-h-[70vh] place-items-center px-4 py-12" data-testid="login-page">
      <div className="glass-card w-full max-w-md p-6 sm:p-8">
        <h1 className="text-2xl font-bold text-slate-900">Вход в AVOPT</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Введите данные своего аккаунта.
        </p>
        <form onSubmit={submit} className="mt-5 grid gap-3">
          <label className="grid gap-1 text-sm font-medium text-slate-700">Логин или почта<input className="h-11 rounded-lg border bg-white px-3" autoComplete="username" required value={identity} onChange={e=>setIdentity(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-medium text-slate-700">Пароль<input type="password" className="h-11 rounded-lg border bg-white px-3" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} /></label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <Button type="submit" disabled={!!pendingRole} className="h-11">Войти</Button>
        </form>
        <div className="mt-5 flex justify-between gap-3 text-sm text-teal-700">
          <Link to="/forgot-password">Забыли пароль?</Link>
          <Link to="/register">Регистрация</Link>
        </div>
      </div>
    </section>
  );
}

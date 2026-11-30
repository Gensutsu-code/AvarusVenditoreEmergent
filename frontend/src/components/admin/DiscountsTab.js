import React from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Save, CreditCard, Settings, Wallet } from 'lucide-react';

export default function DiscountsTab({
  paymentSettings,
  setPaymentSettings,
  prepaymentSettings,
  setPrepaymentSettings,
  handleSavePaymentSettings,
  handleSavePrepaymentSettings
}) {
  return (
    <div className="p-6">
      <div className="space-y-6">
        <h2 className="text-lg font-semibold">Настройки оплаты</h2>
        
        {/* Prepayment Settings */}
        <div className="bg-white border border-zinc-200 rounded-xl p-6 space-y-4">
          <h3 className="font-semibold text-zinc-800 flex items-center gap-2">
            <Wallet className="w-5 h-5 text-purple-500" />
            Предоплата (Баланс)
          </h3>
          <p className="text-sm text-zinc-500">Настройка системы пополнения баланса и оплаты с баланса</p>
          
          <div className="flex items-center gap-4 p-3 bg-purple-50 rounded-lg">
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" className="sr-only peer" 
                checked={prepaymentSettings?.prepayment_enabled !== false}
                onChange={(e) => setPrepaymentSettings({...prepaymentSettings, prepayment_enabled: e.target.checked})} />
              <div className="w-11 h-6 bg-zinc-300 peer-checked:bg-purple-500 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all"></div>
            </label>
            <div>
              <p className="font-medium text-zinc-900">Система предоплаты включена</p>
              <p className="text-xs text-zinc-500">Пользователи могут пополнять баланс и оплачивать с него</p>
            </div>
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-bold uppercase text-zinc-500">Мин. сумма пополнения (₽)</Label>
              <Input 
                type="number" 
                min="0" 
                value={prepaymentSettings?.min_topup_amount || 500}
                onChange={(e) => setPrepaymentSettings({...prepaymentSettings, min_topup_amount: parseFloat(e.target.value) || 0})}
                className="mt-1"
                data-testid="min-topup-amount"
              />
            </div>
            <div>
              <Label className="text-xs font-bold uppercase text-zinc-500">Макс. сумма пополнения (₽)</Label>
              <Input 
                type="number" 
                min="0" 
                value={prepaymentSettings?.max_topup_amount || 100000}
                onChange={(e) => setPrepaymentSettings({...prepaymentSettings, max_topup_amount: parseFloat(e.target.value) || 0})}
                className="mt-1"
                data-testid="max-topup-amount"
              />
            </div>
          </div>
          
          <Button onClick={handleSavePrepaymentSettings} className="bg-purple-500 hover:bg-purple-600" data-testid="save-prepayment-settings-btn">
            <Save className="w-4 h-4 mr-2" /> Сохранить настройки предоплаты
          </Button>
        </div>
        
        {/* Payment methods and adjustments */}
        <div className="bg-white border border-zinc-200 rounded-xl p-6 space-y-4">
          <h3 className="font-semibold text-zinc-800 flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-green-500" />
            Способы оплаты и корректировки цены
          </h3>
          <p className="text-sm text-zinc-500">Включение/отключение способов оплаты. Отрицательное значение = скидка, положительное = наценка</p>
          
          <div className="grid grid-cols-3 gap-4 mt-4">
            <div className={`p-4 rounded-lg border ${paymentSettings.cash_enabled !== false ? 'bg-zinc-50 border-zinc-200' : 'bg-red-50 border-red-200'}`}>
              <div className="flex items-center justify-between mb-3">
                <Label className="text-xs font-bold uppercase text-zinc-500">Наличные</Label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" className="sr-only peer" 
                    checked={paymentSettings.cash_enabled !== false}
                    onChange={(e) => setPaymentSettings({...paymentSettings, cash_enabled: e.target.checked})} />
                  <div className="w-9 h-5 bg-zinc-300 peer-checked:bg-green-500 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"></div>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500">Цена:</span>
                <Input type="number" min="-50" max="50" value={paymentSettings.cash_adjustment ?? -15}
                  onChange={(e) => setPaymentSettings({...paymentSettings, cash_adjustment: parseFloat(e.target.value) || 0})}
                  className="w-20 h-8 text-sm" disabled={paymentSettings.cash_enabled === false} />
                <span className="text-zinc-500 text-sm">%</span>
              </div>
              <p className={`text-xs mt-1 ${(paymentSettings.cash_adjustment ?? -15) < 0 ? 'text-green-600' : (paymentSettings.cash_adjustment ?? -15) > 0 ? 'text-red-600' : 'text-zinc-400'}`}>
                {(paymentSettings.cash_adjustment ?? -15) < 0 ? `Скидка ${Math.abs(paymentSettings.cash_adjustment ?? -15)}%` : 
                 (paymentSettings.cash_adjustment ?? -15) > 0 ? `Наценка +${paymentSettings.cash_adjustment}%` : 'Без изменений'}
              </p>
              {paymentSettings.cash_enabled === false && (
                <p className="text-xs text-red-500 mt-2">Временно недоступно</p>
              )}
            </div>
            
            <div className={`p-4 rounded-lg border ${paymentSettings.card_enabled !== false ? 'bg-blue-50 border-blue-100' : 'bg-red-50 border-red-200'}`}>
              <div className="flex items-center justify-between mb-3">
                <Label className="text-xs font-bold uppercase text-blue-600">Карта (перевод)</Label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" className="sr-only peer" 
                    checked={paymentSettings.card_enabled !== false}
                    onChange={(e) => setPaymentSettings({...paymentSettings, card_enabled: e.target.checked})} />
                  <div className="w-9 h-5 bg-zinc-300 peer-checked:bg-green-500 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"></div>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500">Цена:</span>
                <Input type="number" min="-50" max="50" value={paymentSettings.card_adjustment ?? 0}
                  onChange={(e) => setPaymentSettings({...paymentSettings, card_adjustment: parseFloat(e.target.value) || 0})}
                  className="w-20 h-8 text-sm" disabled={paymentSettings.card_enabled === false} />
                <span className="text-zinc-500 text-sm">%</span>
              </div>
              <p className={`text-xs mt-1 ${(paymentSettings.card_adjustment ?? 0) < 0 ? 'text-green-600' : (paymentSettings.card_adjustment ?? 0) > 0 ? 'text-red-600' : 'text-zinc-400'}`}>
                {(paymentSettings.card_adjustment ?? 0) < 0 ? `Скидка ${Math.abs(paymentSettings.card_adjustment ?? 0)}%` : 
                 (paymentSettings.card_adjustment ?? 0) > 0 ? `Наценка +${paymentSettings.card_adjustment}%` : 'Без изменений'}
              </p>
              {paymentSettings.card_enabled === false && (
                <p className="text-xs text-red-500 mt-2">Временно недоступно</p>
              )}
            </div>
            
            {/* Balance payment */}
            <div className={`p-4 rounded-lg border ${paymentSettings.balance_enabled !== false ? 'bg-purple-50 border-purple-100' : 'bg-red-50 border-red-200'}`}>
              <div className="flex items-center justify-between mb-3">
                <Label className="text-xs font-bold uppercase text-purple-600">Баланс</Label>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" className="sr-only peer" 
                    checked={paymentSettings.balance_enabled !== false}
                    onChange={(e) => setPaymentSettings({...paymentSettings, balance_enabled: e.target.checked})} />
                  <div className="w-9 h-5 bg-zinc-300 peer-checked:bg-green-500 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"></div>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-500">Цена:</span>
                <Input type="number" min="-50" max="50" value={paymentSettings.balance_adjustment ?? 0}
                  onChange={(e) => setPaymentSettings({...paymentSettings, balance_adjustment: parseFloat(e.target.value) || 0})}
                  className="w-20 h-8 text-sm" disabled={paymentSettings.balance_enabled === false} />
                <span className="text-zinc-500 text-sm">%</span>
              </div>
              <p className={`text-xs mt-1 ${(paymentSettings.balance_adjustment ?? 0) < 0 ? 'text-green-600' : (paymentSettings.balance_adjustment ?? 0) > 0 ? 'text-red-600' : 'text-zinc-400'}`}>
                {(paymentSettings.balance_adjustment ?? 0) < 0 ? `Скидка ${Math.abs(paymentSettings.balance_adjustment ?? 0)}%` : 
                 (paymentSettings.balance_adjustment ?? 0) > 0 ? `Наценка +${paymentSettings.balance_adjustment}%` : 'Без изменений'}
              </p>
              {paymentSettings.balance_enabled === false && (
                <p className="text-xs text-red-500 mt-2">Временно недоступно</p>
              )}
            </div>
          </div>
          
          <Button onClick={handleSavePaymentSettings} className="bg-green-500 hover:bg-green-600 mt-4" data-testid="save-payment-settings-btn">
            <Save className="w-4 h-4 mr-2" /> Сохранить настройки оплаты
          </Button>
        </div>

      </div>
    </div>
  );
}

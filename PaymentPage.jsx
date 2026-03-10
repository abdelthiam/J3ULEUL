// ============================================================
// JËLËL - Payment Page
// https://pay.jelel.sn/order/:token
// ============================================================

import { useState, useEffect, useCallback } from 'react'
import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL ?? 'https://api.jelel.sn'

const PROVIDERS = [
  {
    id: 'wave',
    name: 'Wave',
    logo: '/logos/wave.svg',
    color: '#1DC4E9',
    textColor: '#fff',
    description: 'Paiement instantané',
  },
  {
    id: 'orange_money',
    name: 'Orange Money',
    logo: '/logos/orange.svg',
    color: '#FF7900',
    textColor: '#fff',
    description: 'Orange Money Sénégal',
  },
  {
    id: 'free_money',
    name: 'Free Money',
    logo: '/logos/free.svg',
    color: '#E31E24',
    textColor: '#fff',
    description: 'Free Sénégal',
  },
]

function useCountdown(expiresAt) {
  const [remaining, setRemaining] = useState(0)

  useEffect(() => {
    if (!expiresAt) return
    const target = new Date(expiresAt).getTime()
    const tick = () => setRemaining(Math.max(0, target - Date.now()))
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [expiresAt])

  const minutes = Math.floor(remaining / 60000)
  const seconds = Math.floor((remaining % 60000) / 1000)
  const isExpired = remaining === 0
  const progress = expiresAt
    ? (remaining / (30 * 60 * 1000)) * 100
    : 100

  return { minutes, seconds, isExpired, progress, remaining }
}

export default function PaymentPage() {
  const token = window.location.pathname.split('/').pop()
  const params = new URLSearchParams(window.location.search)
  const isSuccess = params.get('success') === '1'
  const isError = params.get('error') === '1'

  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedProvider, setSelectedProvider] = useState(null)
  const [phone, setPhone] = useState('')
  const [paying, setPaying] = useState(false)
  const [checkoutUrl, setCheckoutUrl] = useState(null)
  const [step, setStep] = useState(isSuccess ? 'success' : 'choose') // choose | phone | success | expired

  const { minutes, seconds, isExpired, progress } = useCountdown(order?.payment_link_expires_at)

  useEffect(() => {
    if (isExpired && order && step !== 'success') setStep('expired')
  }, [isExpired, order, step])

  useEffect(() => {
    axios.get(`${API_URL}/v1/payments/order/${token}`)
      .then(({ data }) => { setOrder(data); setLoading(false) })
      .catch((err) => {
        setError(err.response?.data?.error ?? 'Commande introuvable.')
        setLoading(false)
      })
  }, [token])

  const handleProviderSelect = (provider) => {
    setSelectedProvider(provider)
    setStep('phone')
  }

  const handlePay = useCallback(async () => {
    if (!phone.match(/^(77|78|76|70|75)\d{7}$/))
      return alert('Numéro invalide. Exemple: 77 123 45 67')

    setPaying(true)
    try {
      const { data } = await axios.post(`${API_URL}/v1/payments/initiate`, {
        token,
        provider: selectedProvider.id,
        phone: '221' + phone,
      })
      setCheckoutUrl(data.checkoutUrl)
      // Redirect to payment provider
      window.location.href = data.checkoutUrl
    } catch (err) {
      alert(err.response?.data?.error ?? 'Erreur de paiement. Réessayez.')
    } finally {
      setPaying(false)
    }
  }, [token, selectedProvider, phone])

  if (loading) return <LoadingScreen />
  if (error) return <ErrorScreen message={error} />

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100 flex flex-col items-center px-4 py-8">
      {/* Header */}
      <div className="w-full max-w-md mb-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-2xl font-black text-indigo-600 tracking-tight">JËLËL</span>
            <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">pay</span>
          </div>
          <span className="text-sm text-gray-500">{order.shop_name}</span>
        </div>
      </div>

      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm overflow-hidden">
        {/* Order Summary */}
        <div className="bg-gradient-to-r from-indigo-600 to-purple-600 p-6 text-white">
          <p className="text-sm opacity-80 mb-1">Commande {order.order_number}</p>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-bold">{Number(order.total).toLocaleString('fr-SN')}</span>
            <span className="text-xl opacity-80">FCFA</span>
          </div>
        </div>

        {/* Items */}
        <div className="p-4 border-b">
          {order.items?.map((item, i) => (
            <div key={i} className="flex items-center gap-3 py-2">
              {item.image && (
                <img src={item.image} alt={item.name}
                  className="w-12 h-12 rounded-lg object-cover bg-gray-100" />
              )}
              <div className="flex-1">
                <p className="font-medium text-gray-800">{item.name}</p>
                <p className="text-sm text-gray-500">Qté: {item.qty}</p>
              </div>
              <span className="font-semibold text-gray-700">
                {Number(item.price * item.qty).toLocaleString('fr-SN')} FCFA
              </span>
            </div>
          ))}
        </div>

        {/* Timer */}
        {step !== 'success' && step !== 'expired' && (
          <div className="p-4 border-b">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-gray-500">Temps restant</span>
              <span className={`font-mono font-bold text-lg ${
                minutes < 5 ? 'text-red-500' : 'text-gray-700'
              }`}>
                {String(minutes).padStart(2, '0')}:{String(seconds).padStart(2, '0')}
              </span>
            </div>
            <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-1000"
                style={{
                  width: `${progress}%`,
                  backgroundColor: progress > 30 ? '#6366f1' : progress > 10 ? '#f59e0b' : '#ef4444',
                }}
              />
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="p-6">
          {step === 'success' && <SuccessScreen order={order} />}
          {step === 'expired' && <ExpiredScreen />}

          {step === 'choose' && (
            <div>
              <h2 className="font-bold text-gray-800 text-lg mb-4">Choisir le mode de paiement</h2>
              <div className="space-y-3">
                {PROVIDERS.map((provider) => (
                  <button
                    key={provider.id}
                    onClick={() => handleProviderSelect(provider)}
                    className="w-full flex items-center gap-4 p-4 rounded-xl border-2 border-gray-200 hover:border-indigo-300 hover:bg-indigo-50 transition-all text-left"
                  >
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: provider.color }}>
                      <span className="text-white font-bold text-lg">{provider.name[0]}</span>
                    </div>
                    <div>
                      <p className="font-semibold text-gray-800">{provider.name}</p>
                      <p className="text-sm text-gray-500">{provider.description}</p>
                    </div>
                    <svg className="ml-auto w-5 h-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 'phone' && selectedProvider && (
            <div>
              <button onClick={() => setStep('choose')}
                className="flex items-center gap-1 text-sm text-indigo-600 mb-4 hover:underline">
                ← Retour
              </button>
              <h2 className="font-bold text-gray-800 text-lg mb-1">
                {selectedProvider.name}
              </h2>
              <p className="text-sm text-gray-500 mb-6">Entrez votre numéro {selectedProvider.name}</p>

              <div className="relative mb-6">
                <div className="absolute inset-y-0 left-0 flex items-center pl-3">
                  <span className="text-gray-400 font-mono">+221</span>
                </div>
                <input
                  type="tel"
                  placeholder="77 123 45 67"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  className="w-full pl-16 pr-4 py-3 rounded-xl border-2 border-gray-200 focus:border-indigo-400 focus:outline-none text-lg font-mono"
                />
              </div>

              <button
                onClick={handlePay}
                disabled={paying || phone.length < 9}
                className="w-full py-4 rounded-xl text-white font-bold text-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: paying ? '#9ca3af' : selectedProvider.color }}
              >
                {paying ? 'Redirection...' : `Payer ${Number(order.total).toLocaleString('fr-SN')} FCFA`}
              </button>
            </div>
          )}
        </div>
      </div>

      <p className="mt-6 text-xs text-gray-400 text-center">
        Paiement sécurisé • JËLËL Commerce Social 🇸🇳
      </p>
    </div>
  )
}

function SuccessScreen({ order }) {
  return (
    <div className="text-center py-4">
      <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
        <svg className="w-8 h-8 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h2 className="text-xl font-bold text-gray-800 mb-2">Paiement confirmé !</h2>
      <p className="text-gray-500 mb-1">Merci pour votre commande.</p>
      <p className="text-sm text-gray-400">{order.order_number}</p>
    </div>
  )
}

function ExpiredScreen() {
  return (
    <div className="text-center py-4">
      <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
        <svg className="w-8 h-8 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>
      <h2 className="text-xl font-bold text-gray-800 mb-2">Lien expiré</h2>
      <p className="text-gray-500 text-sm">Ce lien de paiement a expiré. Contactez le vendeur pour un nouveau lien.</p>
    </div>
  )
}

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
    </div>
  )
}

function ErrorScreen({ message }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="text-center">
        <p className="text-gray-500">{message}</p>
      </div>
    </div>
  )
}

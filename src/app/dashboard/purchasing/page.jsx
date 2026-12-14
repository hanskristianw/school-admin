"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { supabase } from '@/lib/supabase'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faShoppingCart, faUser } from '@fortawesome/free-solid-svg-icons'
import { Button } from '@/components/ui/button'
import GlobalActionCards from '@/components/GlobalActionCards'
import ProgressLoader from '@/components/ui/ProgressLoader'
import { useTheme } from '@/lib/theme'

export default function PurchasingDashboard() {
  const router = useRouter()
  const { theme } = useTheme()
  const [loading, setLoading] = useState(true)
  const [loadProgress, setLoadProgress] = useState(40)
  const [loadLabel, setLoadLabel] = useState('Loading profile...')
  const [userData, setUserData] = useState(null)

  useEffect(() => {
    const id = localStorage.getItem("kr_id")
    const role = localStorage.getItem("user_role")

    if (!id || !role) {
      localStorage.clear()
      router.replace("/login")
      return
    }

    let active = true
    let doneTimer = null

    const loadUserInfo = async () => {
      setLoading(true)
      setLoadProgress(40)
      setLoadLabel('Loading profile...')
      try {
        const { data, error } = await supabase
          .from('users')
          .select('user_nama_depan, user_nama_belakang, user_profile_picture')
          .eq('user_id', id)
          .single()
        if (error) throw error
        if (active) setUserData(data)
      } catch (e) {
        console.error('Dashboard load error:', e)
      } finally {
        if (!active) return
        setLoadProgress(100)
        setLoadLabel('Ready')
        doneTimer = setTimeout(() => {
          if (active) setLoading(false)
        }, 100)
      }
    }

    loadUserInfo()
    return () => {
      active = false
      if (doneTimer) clearTimeout(doneTimer)
    }
  }, [router])

  if (loading) {
    return <ProgressLoader progress={loadProgress} label={loadLabel} />
  }

  return (
    <div className="min-h-screen" style={{ background: theme.pageBg }}>
      {/* Header */}
      <div className="px-6 py-7" style={{ background: theme.cardBg, borderBottom: `1px solid ${theme.border}` }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            {userData?.user_profile_picture ? (
              <img
                src={userData.user_profile_picture}
                alt="Foto profil"
                className="w-11 h-11 object-cover"
                style={{ borderRadius: '8px', border: `1px solid ${theme.border}` }}
                referrerPolicy="no-referrer"
              />
            ) : (
              <div
                className="w-11 h-11 flex items-center justify-center"
                style={{ borderRadius: '8px', background: theme.subtleBg, border: `1px solid ${theme.border}` }}
              >
                <FontAwesomeIcon icon={faUser} style={{ fontSize: '20px', color: theme.textSecondary }} />
              </div>
            )}
            <div>
              <p
                className="text-[11px] mb-0.5"
                style={{ color: theme.textSecondary, letterSpacing: '0.07em', textTransform: 'uppercase' }}
              >
                Purchasing Overview
              </p>
              <h1
                className="text-lg font-semibold"
                style={{ color: theme.textPrimary, letterSpacing: '-0.02em' }}
              >
                {`${userData?.user_nama_depan || ''} ${userData?.user_nama_belakang || ''}`.trim() || '—'}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <p
              className="hidden sm:block text-[11px]"
              style={{ color: theme.textSecondary, fontFamily: "'SF Mono', 'JetBrains Mono', monospace" }}
            >
              {new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          </div>
        </div>
      </div>

      {/* Action Cards — FPB pending & keterlambatan belum diisi */}
      <GlobalActionCards />

      {/* Quick Actions - Floating Button */}
      <div className="fixed bottom-6 right-6 flex flex-col gap-3">
        <Button
          onClick={() => router.push('/stock/uniform/add')}
          className="bg-blue-600 hover:bg-blue-700 text-white shadow-lg rounded-full w-14 h-14 flex items-center justify-center"
          title="Create Purchase Order"
        >
          <FontAwesomeIcon icon={faShoppingCart} className="text-xl" />
        </Button>
      </div>
    </div>
  )
}

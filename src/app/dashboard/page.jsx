"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { supabase } from '@/lib/supabase'
import ProgressLoader from '@/components/ui/ProgressLoader'

export default function Dashboard() {
  const router = useRouter()
  const [progress, setProgress] = useState(15)
  const [statusLabel, setStatusLabel] = useState('Checking account...')

  useEffect(() => {
    let active = true

    const redirectToDashboard = async () => {
      const id = localStorage.getItem("kr_id")
      const roleData = localStorage.getItem("user_data")

      if (!id || !roleData) {
        localStorage.clear()
        router.replace("/login")
        return
      }

      const userId = parseInt(id, 10)
      if (!Number.isFinite(userId)) {
        localStorage.clear()
        router.replace("/login")
        return
      }

      const cacheKey = `dashboard_default_route:${userId}`
      try {
        const cachedRoute = sessionStorage.getItem(cacheKey)
        if (cachedRoute && cachedRoute.startsWith('/dashboard/')) {
          if (!active) return
          setProgress(35)
          setStatusLabel('Opening dashboard...')
          router.replace(cachedRoute)
          return
        }
      } catch {}

      try {
        let defaultRoute = null

        // Single joined query first (users -> role -> dashboard_type)
        const { data: joinedData, error: joinedErr } = await supabase
          .from('users')
          .select('user_role_id, role:user_role_id(dashboard_type_id, role_priority, dashboard_type(default_route))')
          .eq('user_id', userId)
          .single()

        if (!joinedErr && joinedData) {
          const joinedRole = Array.isArray(joinedData.role) ? joinedData.role[0] : joinedData.role
          const joinedDt = Array.isArray(joinedRole?.dashboard_type)
            ? joinedRole.dashboard_type[0]
            : joinedRole?.dashboard_type
          defaultRoute = joinedDt?.default_route || null
        }

        // Fallback to 2-step lookup if PostgREST relationship join failed or returned null
        if (!defaultRoute) {
          const { data: userRoles, error: userErr } = await supabase
            .from('users')
            .select('user_role_id')
            .eq('user_id', userId)
            .single()

          if (userErr) throw userErr

          const roleId = userRoles?.user_role_id
          if (!roleId) {
            console.error('No role assigned to user')
            router.replace("/login")
            return
          }

          const { data: roleInfo, error: roleErr } = await supabase
            .from('role')
            .select('dashboard_type_id, role_priority, dashboard_type(default_route)')
            .eq('role_id', roleId)
            .single()

          if (roleErr) throw roleErr
          defaultRoute = roleInfo?.dashboard_type?.default_route || null
        }

        if (!defaultRoute) {
          console.error('No dashboard type configured for this role')
          router.replace("/login")
          return
        }

        try {
          sessionStorage.setItem(cacheKey, defaultRoute)
        } catch {}

        if (!active) return
        setProgress(35)
        setStatusLabel('Opening dashboard...')
        router.replace(defaultRoute)
      } catch (e) {
        console.error('Dashboard redirect error:', e)
        router.replace("/login")
      }
    }

    redirectToDashboard()
    return () => { active = false }
  }, [router])

  return <ProgressLoader progress={progress} label={statusLabel} />
}

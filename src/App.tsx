import { useEffect } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { createUser, setActiveUser, useActiveUser, useUsers } from './lib/store'
import { TabBar } from './components/ui'
import { BodyWeightPage } from './pages/BodyWeight'
import { DashboardPage } from './pages/Dashboard'
import { ExerciseDetailPage } from './pages/ExerciseDetail'
import { ExercisesPage } from './pages/Exercises'
import { SettingsPage } from './pages/Settings'
import { TemplateEditorPage } from './pages/TemplateEditor'
import { WorkoutEditorPage } from './pages/WorkoutEditor'
import { WorkoutsPage } from './pages/Workouts'

/** Keeps the active user valid: it may have been deleted here or on another device. */
function ActiveUserGuard() {
  const users = useUsers()
  const active = useActiveUser()
  useEffect(() => {
    if (!users || users.some((u) => u.id === active)) return
    if (users.length) setActiveUser(users[0].id)
    else void createUser('').then(setActiveUser)
  }, [users, active])
  return null
}

export default function App() {
  return (
    <HashRouter>
      <ActiveUserGuard />
      <div className="app">
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/allenamenti" element={<WorkoutsPage />} />
          <Route path="/allenamenti/:id" element={<WorkoutEditorPage />} />
          <Route path="/schede/:id" element={<TemplateEditorPage />} />
          <Route path="/esercizi" element={<ExercisesPage />} />
          <Route path="/esercizi/:id" element={<ExerciseDetailPage />} />
          <Route path="/peso" element={<BodyWeightPage />} />
          <Route path="/impostazioni" element={<SettingsPage />} />
          <Route path="*" element={<DashboardPage />} />
        </Routes>
      </div>
      <TabBar />
    </HashRouter>
  )
}

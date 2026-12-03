import { HashRouter, Route, Routes } from 'react-router-dom'
import { TabBar } from './components/ui'
import { BodyWeightPage } from './pages/BodyWeight'
import { DashboardPage } from './pages/Dashboard'
import { ExerciseDetailPage } from './pages/ExerciseDetail'
import { ExercisesPage } from './pages/Exercises'
import { SettingsPage } from './pages/Settings'
import { TemplateEditorPage } from './pages/TemplateEditor'
import { WorkoutEditorPage } from './pages/WorkoutEditor'
import { WorkoutsPage } from './pages/Workouts'

export default function App() {
  return (
    <HashRouter>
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

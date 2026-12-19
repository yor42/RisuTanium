package io.github.yor42.risutanium

import android.app.job.JobParameters
import android.app.job.JobService
import android.os.Build

// The job host for scheduled runs. Thin: the run itself is SchedExecutor on a dedicated thread. Every
// callback contains every Throwable; a contained failure in onStartJob answers false.
class SchedJobService : JobService() {
  override fun onStartJob(params: JobParameters?): Boolean {
    try {
      val job = params ?: return false
      val graph = SchedAndroid.graph(this)
      SchedAndroid.observeVisibility(this)
      if (!graph.host.begin()) return false
      val expedited = Build.VERSION.SDK_INT >= SCHED_EXPEDITED_MIN_SDK && job.isExpeditedJob
      try {
        Thread({ graph.host.body(expedited) { jobFinished(job, false) } }, "sched-job").start()
      } catch (e: Throwable) {
        graph.host.abortStart()
        throw e
      }
      return true
    } catch (e: Throwable) {
      SchedAndroid.log(SCHED_LOG_JOB_START)
      return false
    }
  }

  override fun onStopJob(params: JobParameters?): Boolean {
    try {
      SchedAndroid.graph(this).host.onStop()
    } catch (e: Throwable) {
      SchedAndroid.log(SCHED_LOG_JOB_STOP)
    }
    return false
  }
}

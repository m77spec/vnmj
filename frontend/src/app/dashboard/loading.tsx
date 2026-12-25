export default function DashboardLoading() {
    return (
        <div className="min-h-[60vh] animate-pulse" role="status" aria-label="Loading dashboard page">
            <span className="sr-only">جارٍ تحميل الصفحة...</span>
            <div className="mb-8 h-8 w-2/5 rounded-lg bg-gray-200 dark:bg-white/10" />
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2, 3].map((item) => (
                    <div key={item} className="h-28 rounded-2xl border border-gray-200 bg-gray-100 dark:border-white/10 dark:bg-white/5" />
                ))}
            </div>
            <div className="h-72 rounded-2xl border border-gray-200 bg-gray-100 dark:border-white/10 dark:bg-white/5" />
        </div>
    );
}

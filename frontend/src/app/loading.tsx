export default function Loading() {
    return (
        <main
            className="mx-auto min-h-[60vh] w-full max-w-7xl animate-pulse px-4 py-10 sm:px-6 lg:px-8"
            role="status"
            aria-label="Loading page"
        >
            <span className="sr-only">جارٍ تحميل الصفحة...</span>
            <div className="mb-8 h-8 w-2/5 rounded-lg bg-gray-200 dark:bg-white/10" />
            <div className="mb-10 h-4 w-3/5 rounded bg-gray-100 dark:bg-white/5" />
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((item) => (
                    <div key={item} className="overflow-hidden rounded-2xl border border-gray-200 dark:border-white/10">
                        <div className="aspect-[16/9] bg-gray-200 dark:bg-white/10" />
                        <div className="space-y-3 p-5">
                            <div className="h-5 w-4/5 rounded bg-gray-200 dark:bg-white/10" />
                            <div className="h-4 w-full rounded bg-gray-100 dark:bg-white/5" />
                            <div className="h-4 w-2/3 rounded bg-gray-100 dark:bg-white/5" />
                        </div>
                    </div>
                ))}
            </div>
        </main>
    );
}

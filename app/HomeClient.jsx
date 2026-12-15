'use client'

import './polyfill'
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ensureCacheBelongsTo, signOut } from './lib/db'
import Layout from './components/Layout'
import Library from './components/Library'
import ReaderView from './components/Reader/ReaderView'
import BookDetailView from './components/BookDetailView'
import CategoryDetailView from './components/CategoryDetailView'
import CategoriesGallery from './components/CategoriesGallery'
import ArchiveView from './components/Archive/ArchiveView'
import SavedView from './components/SavedView'

export default function HomeClient({ setupWarning = null, user = null }) {
    const router = useRouter()
    // Don't render library views until the offline cache is confirmed to
    // belong to this user (it may hold another account's data on a shared device).
    const [cacheReady, setCacheReady] = useState(!user)

    useEffect(() => {
        if (!user?.id) return
        let cancelled = false
        ensureCacheBelongsTo(user.id)
            .catch(() => {})
            .finally(() => {
                if (!cancelled) setCacheReady(true)
            })
        return () => {
            cancelled = true
        }
    }, [user?.id])

    const handleLogout = async () => {
        try {
            await signOut()
        } finally {
            router.replace('/login')
            router.refresh()
        }
    }

    const [view, setView] = useState('home')
    const [currentBookId, setCurrentBookId] = useState(null)
    const [currentCategory, setCurrentCategory] = useState(null)
    const [globalSearchQuery, setGlobalSearchQuery] = useState('')

    const openBook = (bookId) => {
        setCurrentBookId(bookId);
        setView('detail');
    };

    const startReading = () => {
        setView('reader');
    };

    const closeBook = () => {
        setCurrentBookId(null);
        setView('home');
    };

    const backToDetail = () => {
        setView('detail');
    };

    const openCategory = (category) => {
        setCurrentCategory(category);
        setView('category');
    };

    const closeCategory = () => {
        setCurrentCategory(null);
        setView('categories');
    };

    // Main Navigation Handler
    const handleNavigate = (targetView) => {
        setView(targetView);
        if (targetView === 'home' || targetView === 'categories' || targetView === 'archive' || targetView === 'saved') {
            setCurrentBookId(null);
            setCurrentCategory(null);
        }
    };

    return (
        <Layout
            onNavigate={handleNavigate}
            activeView={view}
            globalSearchQuery={globalSearchQuery}
            onGlobalSearchChange={setGlobalSearchQuery}
            onLogout={handleLogout}
        >
            {setupWarning && (
                <div
                    style={{
                        margin: '12px 24px 0',
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: '#fff7ed',
                        border: '1px solid #fed7aa',
                        color: '#9a3412',
                        fontSize: 13,
                    }}
                >
                    <strong>Supabase setup warning:</strong> {setupWarning}
                </div>
            )}
            {cacheReady && view === 'home' && (
                <Library onOpenBook={openBook} globalSearchQuery={globalSearchQuery} />
            )}
            {cacheReady && view === 'archive' && <ArchiveView onOpenBook={openBook} globalSearchQuery={globalSearchQuery} />}
            {cacheReady && view === 'saved' && <SavedView onOpenBook={openBook} />}
            {cacheReady && view === 'categories' && <CategoriesGallery onOpenCategory={openCategory} />}
            {cacheReady && view === 'detail' && (
                <BookDetailView
                    bookId={currentBookId}
                    onClose={closeBook}
                    onRead={startReading}
                    onOpenCategory={openCategory}
                />
            )}
            {cacheReady && view === 'reader' && <ReaderView bookId={currentBookId} onClose={backToDetail} />}
            {cacheReady && view === 'category' && (
                <CategoryDetailView
                    category={currentCategory}
                    onClose={closeCategory}
                    onOpenBook={openBook}
                />
            )}
        </Layout>
    )
}

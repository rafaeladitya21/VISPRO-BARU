<?php

use App\Http\Controllers\LetsTalkController;
use Illuminate\Support\Facades\Route;

// ========== HALAMAN UTAMA (PUBLIK) ==========
Route::get('/', function () {
    return view('dashboard');
})->name('home');

// ========== LET'S TALK (FORM KONTAK) ==========
Route::view('/lets-talk', 'lets-talk')->name('lets-talk');
Route::post('/lets-talk', LetsTalkController::class)
    ->middleware('throttle:5,1')
    ->name('lets-talk.store');

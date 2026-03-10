// ============================================================
// JËLËL - Flutter Mobile App (Vendeur)
// ============================================================
// pubspec.yaml dependencies:
// flutter_bloc, go_router, dio, web_socket_channel,
// shared_preferences, cached_network_image, intl

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import 'core/theme.dart';
import 'core/router.dart';
import 'core/di.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await setupDependencies();
  runApp(const JelelApp());
}

class JelelApp extends StatelessWidget {
  const JelelApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp.router(
      title: 'JËLËL',
      theme: JelelTheme.light,
      routerConfig: appRouter,
      debugShowCheckedModeBanner: false,
    );
  }
}

// ============================================================
// THEME
// ============================================================

// core/theme.dart
class JelelTheme {
  static ThemeData get light => ThemeData(
    useMaterial3: true,
    colorSchemeSeed: const Color(0xFF6366F1), // Indigo
    fontFamily: 'Inter',
    appBarTheme: const AppBarTheme(
      centerTitle: true,
      elevation: 0,
      backgroundColor: Colors.white,
      foregroundColor: Color(0xFF1F2937),
    ),
    cardTheme: CardTheme(
      elevation: 0,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      color: Colors.white,
    ),
  );
}

// ============================================================
// DASHBOARD SCREEN
// ============================================================

class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF9FAFB),
      appBar: AppBar(
        title: const Text('JËLËL', style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: -1)),
        actions: [
          IconButton(icon: const Icon(Icons.notifications_outlined), onPressed: () {}),
          const SizedBox(width: 8),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {},
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Revenue Card
            _RevenueCard(),
            const SizedBox(height: 16),
            // Stats Row
            Row(children: [
              Expanded(child: _StatCard(label: 'Commandes', value: '24', icon: Icons.shopping_bag_outlined, color: Colors.blue)),
              const SizedBox(width: 12),
              Expanded(child: _StatCard(label: 'En attente', value: '8', icon: Icons.pending_outlined, color: Colors.orange)),
            ]),
            const SizedBox(height: 16),
            // Quick Actions
            _SectionTitle('Actions rapides'),
            const SizedBox(height: 12),
            _QuickActions(),
            const SizedBox(height: 16),
            // Recent Orders
            _SectionTitle('Commandes récentes'),
            const SizedBox(height: 12),
            _RecentOrdersList(),
          ],
        ),
      ),
      bottomNavigationBar: _BottomNav(currentIndex: 0),
    );
  }
}

class _RevenueCard extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [Color(0xFF6366F1), Color(0xFF8B5CF6)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text("Revenus aujourd'hui", style: TextStyle(color: Colors.white70, fontSize: 13)),
          const SizedBox(height: 8),
          const Text('127 500 FCFA', style: TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.bold)),
          const SizedBox(height: 16),
          Row(children: [
            _MiniStat(label: 'Lives', value: '2'),
            const SizedBox(width: 24),
            _MiniStat(label: 'Vendus', value: '18'),
            const SizedBox(width: 24),
            _MiniStat(label: 'Payés', value: '14'),
          ]),
        ],
      ),
    );
  }
}

class _MiniStat extends StatelessWidget {
  final String label, value;
  const _MiniStat({required this.label, required this.value});

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(value, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 18)),
      Text(label, style: const TextStyle(color: Colors.white70, fontSize: 11)),
    ],
  );
}

class _StatCard extends StatelessWidget {
  final String label, value;
  final IconData icon;
  final Color color;
  const _StatCard({required this.label, required this.value, required this.icon, required this.color});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
    child: Row(children: [
      Container(
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(color: color.withOpacity(0.1), borderRadius: BorderRadius.circular(10)),
        child: Icon(icon, color: color, size: 20),
      ),
      const SizedBox(width: 12),
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
        Text(label, style: const TextStyle(color: Colors.grey, fontSize: 12)),
      ]),
    ]),
  );
}

// ============================================================
// LIVE ASSISTANT SCREEN
// ============================================================

class LiveAssistantScreen extends StatefulWidget {
  final String sessionId;
  const LiveAssistantScreen({super.key, required this.sessionId});

  @override
  State<LiveAssistantScreen> createState() => _LiveAssistantScreenState();
}

class _LiveAssistantScreenState extends State<LiveAssistantScreen> {
  final List<Map<String, dynamic>> _events = [];
  bool _isLive = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0F0F1A),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0F0F1A),
        foregroundColor: Colors.white,
        title: Row(children: [
          if (_isLive) ...[
            Container(
              width: 8, height: 8,
              decoration: const BoxDecoration(color: Colors.red, shape: BoxShape.circle),
            ),
            const SizedBox(width: 8),
            const Text('EN DIRECT', style: TextStyle(color: Colors.red, fontWeight: FontWeight.bold, fontSize: 14)),
          ] else
            const Text('Assistant Live', style: TextStyle(color: Colors.white)),
        ]),
        actions: [
          TextButton(
            onPressed: _toggleLive,
            child: Text(
              _isLive ? 'Terminer' : 'Démarrer',
              style: TextStyle(color: _isLive ? Colors.red : const Color(0xFF6366F1)),
            ),
          ),
        ],
      ),
      body: Column(children: [
        // Live stats bar
        if (_isLive) _LiveStatsBar(),
        // Events feed
        Expanded(
          child: _events.isEmpty
            ? Center(child: Text(
                _isLive ? 'En attente de commentaires...' : 'Démarrez votre live TikTok',
                style: const TextStyle(color: Colors.white54),
              ))
            : ListView.builder(
                reverse: true,
                padding: const EdgeInsets.all(16),
                itemCount: _events.length,
                itemBuilder: (ctx, i) => _EventTile(event: _events[i]),
              ),
        ),
      ]),
    );
  }

  void _toggleLive() {
    setState(() => _isLive = !_isLive);
    // TODO: Call API to start/stop live session
  }
}

class _LiveStatsBar extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
    color: const Color(0xFF1A1A2E),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.spaceAround,
      children: [
        _LiveStat(icon: Icons.shopping_cart, value: '12', label: 'Commandes'),
        _LiveStat(icon: Icons.check_circle, value: '8', label: 'Payées'),
        _LiveStat(icon: Icons.money, value: '67 500', label: 'FCFA'),
      ],
    ),
  );
}

class _LiveStat extends StatelessWidget {
  final IconData icon;
  final String value, label;
  const _LiveStat({required this.icon, required this.value, required this.label});

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Row(children: [
        Icon(icon, color: const Color(0xFF6366F1), size: 14),
        const SizedBox(width: 4),
        Text(value, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
      ]),
      Text(label, style: const TextStyle(color: Colors.white54, fontSize: 10)),
    ],
  );
}

class _EventTile extends StatelessWidget {
  final Map<String, dynamic> event;
  const _EventTile({required this.event});

  @override
  Widget build(BuildContext context) {
    final isOrder = event['type'] == 'new_order';
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isOrder ? const Color(0xFF1A2A1A) : const Color(0xFF1A1A2E),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: isOrder ? Colors.green.withOpacity(0.4) : Colors.white.withOpacity(0.05),
        ),
      ),
      child: Row(children: [
        if (isOrder)
          const Icon(Icons.shopping_bag, color: Colors.green, size: 18)
        else
          const Icon(Icons.chat_bubble_outline, color: Colors.white38, size: 18),
        const SizedBox(width: 10),
        Expanded(child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              event['username'] ?? '',
              style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w600, fontSize: 12),
            ),
            Text(
              event['text'] ?? '',
              style: TextStyle(color: isOrder ? Colors.green : Colors.white54, fontSize: 13),
            ),
          ],
        )),
        if (isOrder && event['total'] != null)
          Text(
            '${event['total']} FCFA',
            style: const TextStyle(color: Colors.green, fontWeight: FontWeight.bold, fontSize: 13),
          ),
      ]),
    );
  }
}

// ============================================================
// BOTTOM NAV
// ============================================================

class _QuickActions extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Row(children: [
    _ActionBtn(label: 'Nouveau live', icon: Icons.videocam, color: Colors.red, onTap: () {}),
    const SizedBox(width: 12),
    _ActionBtn(label: 'Produits', icon: Icons.inventory_2_outlined, color: Colors.blue, onTap: () {}),
    const SizedBox(width: 12),
    _ActionBtn(label: 'Commandes', icon: Icons.receipt_long_outlined, color: Colors.green, onTap: () {}),
  ]);
}

class _ActionBtn extends StatelessWidget {
  final String label;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;
  const _ActionBtn({required this.label, required this.icon, required this.color, required this.onTap});

  @override
  Widget build(BuildContext context) => Expanded(
    child: InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 12),
        decoration: BoxDecoration(
          color: color.withOpacity(0.08),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: color.withOpacity(0.2)),
        ),
        child: Column(children: [
          Icon(icon, color: color, size: 22),
          const SizedBox(height: 4),
          Text(label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w600)),
        ]),
      ),
    ),
  );
}

class _SectionTitle extends StatelessWidget {
  final String text;
  const _SectionTitle(this.text);

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF1F2937)),
  );
}

class _RecentOrdersList extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Column(
    children: List.generate(3, (i) => _OrderCard(
      orderNumber: 'JEL-${20240001 + i}',
      customer: '@user_${i + 1}',
      product: 'Robe wax taille M',
      total: '${(15000 + i * 3000).toString()} FCFA',
      status: i == 0 ? 'paid' : i == 1 ? 'pending_payment' : 'confirmed',
    )),
  );
}

class _OrderCard extends StatelessWidget {
  final String orderNumber, customer, product, total, status;
  const _OrderCard({required this.orderNumber, required this.customer,
    required this.product, required this.total, required this.status});

  Color get statusColor => switch(status) {
    'paid' || 'confirmed' => Colors.green,
    'pending_payment' => Colors.orange,
    _ => Colors.grey,
  };

  String get statusLabel => switch(status) {
    'paid' => 'Payée',
    'confirmed' => 'Confirmée',
    'pending_payment' => 'En attente',
    _ => status,
  };

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(bottom: 8),
    padding: const EdgeInsets.all(16),
    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
    child: Row(children: [
      Expanded(child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(orderNumber, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
          const SizedBox(height: 2),
          Text(customer, style: const TextStyle(color: Colors.grey, fontSize: 12)),
          Text(product, style: const TextStyle(fontSize: 13)),
        ],
      )),
      Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Text(total, style: const TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 4),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(
            color: statusColor.withOpacity(0.1),
            borderRadius: BorderRadius.circular(20),
          ),
          child: Text(statusLabel, style: TextStyle(color: statusColor, fontSize: 11, fontWeight: FontWeight.w600)),
        ),
      ]),
    ]),
  );
}

class _BottomNav extends StatelessWidget {
  final int currentIndex;
  const _BottomNav({required this.currentIndex});

  @override
  Widget build(BuildContext context) => NavigationBar(
    selectedIndex: currentIndex,
    destinations: const [
      NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Accueil'),
      NavigationDestination(icon: Icon(Icons.videocam_outlined), selectedIcon: Icon(Icons.videocam), label: 'Live'),
      NavigationDestination(icon: Icon(Icons.inventory_2_outlined), selectedIcon: Icon(Icons.inventory_2), label: 'Produits'),
      NavigationDestination(icon: Icon(Icons.receipt_long_outlined), selectedIcon: Icon(Icons.receipt_long), label: 'Commandes'),
      NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profil'),
    ],
  );
}

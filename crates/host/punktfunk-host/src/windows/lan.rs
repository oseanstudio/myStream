use std::net::IpAddr;
use windows::Win32::NetworkManagement::IpHelper::{
    GetIfEntry2, IF_TYPE_ETHERNET_CSMACD, IF_TYPE_IEEE80211, MIB_IF_ROW2,
};

// HardwareInterface is the low bit of MIB_IF_ROW2.InterfaceAndOperStatusFlags.
const HARDWARE_INTERFACE: u8 = 1;

fn is_physical_lan(index: u32) -> bool {
    let mut row = MIB_IF_ROW2 {
        InterfaceIndex: index,
        ..Default::default()
    };
    // SAFETY: row is writable and the input index selects the interface to query.
    let result = unsafe { GetIfEntry2(&mut row) };
    result.is_ok()
        && row.InterfaceAndOperStatusFlags._bitfield & HARDWARE_INTERFACE != 0
        && matches!(row.Type, IF_TYPE_ETHERNET_CSMACD | IF_TYPE_IEEE80211)
}

/// Use the active hardware LAN even when the default route points to a tunnel.
pub(crate) fn addresses() -> Vec<IpAddr> {
    let routed = crate::host::primary_local_ip();
    let interfaces = if_addrs::get_if_addrs().unwrap_or_default();
    select_addresses(
        interfaces
            .iter()
            .filter(|interface| interface.is_oper_up())
            .filter_map(|interface| Some((interface.index?, interface.ip()))),
        routed,
        is_physical_lan,
    )
}

fn select_addresses(
    interfaces: impl IntoIterator<Item = (u32, IpAddr)>,
    routed: Option<IpAddr>,
    is_physical: impl Fn(u32) -> bool,
) -> Vec<IpAddr> {
    let mut physical = Vec::new();
    for (index, ip) in interfaces {
        let IpAddr::V4(v4) = ip else { continue };
        if !v4.is_loopback() && !v4.is_unspecified() && !v4.is_link_local() && is_physical(index) {
            physical.push(ip);
        }
    }
    physical.sort_unstable_by_key(|ip| (Some(*ip) != routed, *ip));
    physical.dedup();
    if physical.is_empty() {
        physical.extend(routed);
    }
    physical
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hardware_lan_takes_precedence_over_a_vpn_default_route() {
        let vpn = IpAddr::from([10, 2, 0, 2]);
        let ethernet = IpAddr::from([192, 168, 1, 10]);
        let wifi = IpAddr::from([192, 168, 2, 10]);
        let rows = [(3, vpn), (6, wifi), (5, ethernet), (5, ethernet)];
        let hardware_lan = |index| index == 5 || index == 6;
        assert_eq!(
            select_addresses(rows, Some(vpn), hardware_lan),
            [ethernet, wifi]
        );
        assert_eq!(
            select_addresses(rows, Some(wifi), hardware_lan),
            [wifi, ethernet]
        );
        assert_eq!(select_addresses([(3, vpn)], Some(vpn), hardware_lan), [vpn]);
    }
}

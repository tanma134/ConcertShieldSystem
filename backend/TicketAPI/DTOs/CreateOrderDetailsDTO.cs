using System.ComponentModel.DataAnnotations;

namespace TicketAPI.DTOs
{
    public class CreateOrderDetailsDTO
    {
        public int TicketTypeId { get; set; }

        [Range(1, int.MaxValue, ErrorMessage = "Quantity must be greater than zero")]
        public int Quantity { get; set; }
        public List<int> SeatIds { get; set; } = new();
    }
}
